// Real maps in real browsers. BROWSERS=chromium,firefox,webkit chooses which ones.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {after, before, describe, test} from 'node:test';
import {crc32, deflateSync} from 'node:zlib';
import * as playwright from 'playwright';

const ROOT = new URL('../', import.meta.url);
const TYPES = {html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png'};

function png(size, colorAt) {
	const rows = Buffer.alloc(size * (3 * size + 1));
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) { rows.set(colorAt(x, y), y * (3 * size + 1) + 1 + 3 * x); }
	}
	const chunk = (name, data) => {
		const body = Buffer.concat([Buffer.from(name), data]);
		const frame = Buffer.alloc(body.length + 8);
		frame.writeUInt32BE(data.length, 0);
		body.copy(frame, 4);
		frame.writeUInt32BE(crc32(body), body.length + 4);
		return frame;
	};
	const head = Buffer.alloc(13);
	head.writeUInt32BE(size, 0);
	head.writeUInt32BE(size, 4);
	head.set([8, 2, 0, 0, 0], 8);
	return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

const CITY = [[245, 240, 230], [250, 180, 60], [40, 40, 60], [200, 210, 220], [90, 120, 60]];
const SEA = png(256, () => [12, 24, 60]);
const STREETS = png(256, (x, y) => CITY[(Math.floor(x / 5) * 7 + Math.floor(y / 7) * 3 + Math.floor((x + y) / 11)) % CITY.length]);

/** The files of this folder, and tiles: /chess/ is sea and streets by turns, /streets/ is streets everywhere. */
async function serve(cors) {
	const server = createServer(async (request, response) => {
		const {pathname} = new URL(request.url, 'http://localhost');
		const [, kind, x, y] = pathname.match(/^\/(chess|streets)\/\d+\/(-?\d+)\/(-?\d+)\.png$/) ?? [];
		try {
			const body = kind ? (kind === 'chess' && (Number(x) + Number(y)) % 2 === 0 ? SEA : STREETS) : await readFile(new URL(`.${pathname}`, ROOT));
			response.writeHead(200, {'content-type': TYPES[pathname.split('.').pop()], ...(cors && {'access-control-allow-origin': '*'})});
			response.end(body);
		} catch {
			response.writeHead(404).end();
		}
	});
	await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
	return {address: `http://127.0.0.1:${server.address().port}`, close: () => server.close()};
}

const rest = page => page.waitForTimeout(700);
const last = page => page.evaluate(() => window.places.at(-1));
const boxOf = page => page.locator('.leaflet-calm-spot').first().boundingBox();
const apart = (a, b) => a.x + a.width <= b.x + 1 || b.x + b.width <= a.x + 1 || a.y + a.height <= b.y + 1 || b.y + b.height <= a.y + 1;

/** The contrast of the words in their worst spot, taken from a photo of the screen, with nothing borrowed from the plugin. */
async function contrastOnScreen(page) {
	const words = page.locator('.leaflet-calm-spot').first();
	const ink = await words.evaluate(element => getComputedStyle(element).color);
	const text = await words.evaluate((element) => {
		const range = document.createRange();
		range.selectNodeContents(element);
		const {x, y, width, height} = range.getBoundingClientRect();
		return {x, y, width, height};
	});
	const hide = await page.addStyleTag({content: '.leaflet-calm-spot, .leaflet-calm-spot * { -webkit-text-fill-color: transparent !important; text-decoration-color: transparent !important; }'});
	const photo = (await page.screenshot({clip: text, animations: 'allow'})).toString('base64');
	await hide.evaluate(element => element.remove());
	return page.evaluate(async ([photo, ink]) => {
		const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${photo}`)).blob());
		const canvas = document.createElement('canvas');
		canvas.width = image.width;
		canvas.height = image.height;
		const brush = canvas.getContext('2d');
		brush.drawImage(image, 0, 0);
		const {data} = brush.getImageData(0, 0, image.width, image.height);
		const light = (red, green, blue) => [red, green, blue]
			.map(value => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4))
			.reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
		const own = light(...ink.match(/[\d.]+/g).slice(0, 3).map(Number));
		let worst = 21;
		for (let top = 0; top + 6 <= image.height; top += 6) {
			for (let left = 0; left + 6 <= image.width; left += 6) {
				let sum = 0;
				for (let i = 0; i < 36; i++) {
					const at = 4 * ((top + Math.floor(i / 6)) * image.width + left + i % 6);
					sum += light(data[at], data[at + 1], data[at + 2]);
				}
				const [dark, bright] = [own, sum / 36].sort((a, b) => a - b);
				worst = Math.min(worst, (bright + 0.05) / (dark + 0.05));
			}
		}
		return worst;
	}, [photo, ink]);
}

const [open, closed] = await Promise.all([serve(true), serve(false)]);
after(() => { open.close(); closed.close(); });

for (const name of (process.env.BROWSERS ?? 'chromium').split(',')) { describe(name, () => inBrowser(name)); }

function inBrowser(name) {
	let browser;
	before(async () => { browser = await playwright[name].launch(); });
	after(() => browser.close());

	/** Every test gets a page of its own, and fails when the page reports an error. */
	const on = (version, title, run) => test(`Leaflet ${version}: ${title}`, async () => {
		const page = await browser.newPage({viewport: {width: 800, height: 500}});
		const errors = [];
		const messages = [];
		page.on('pageerror', error => errors.push(error.message));
		page.on('console', message => messages.push(message.text()));
		await page.goto(`${open.address}/test/page.html?v=${version}`);
		await page.waitForFunction(() => window.ready);
		await run(page, messages);
		await page.close();
		assert.deepEqual(errors, []);
	});
	function start(page, kind, options, mapOptions, from = open) {
		const url = `${from.address}/${kind}/{z}/{x}/{y}.png`;
		return page.evaluate(([url, options, mapOptions]) => window.start(url, options, mapOptions), [url, options, mapOptions]);
	}

	withLeaflet(1);
	withLeaflet(2);

	function withLeaflet(version) {
		on(version, 'a title finds the calm water, and stays readable while the map is dragged', async (page) => {
			await start(page, 'chess');
			await page.evaluate(() => { window.title = window.words('A title<br>of two lines', {position: 'center'}); });
			await rest(page);
			const calm = await last(page);
			assert.equal(calm.ink, '#fff');
			assert.equal(calm.sheet, 0);
			assert.ok(calm.busy < 0.05 && calm.contrast > 10, JSON.stringify(calm));
			assert.ok(await contrastOnScreen(page) > 10);

			const before = await boxOf(page);
			await page.mouse.move(700, 450);
			await page.mouse.down();
			for (let step = 1; step <= 6; step++) {
				await page.mouse.move(700 - 45 * step, 450 - 20 * step, {steps: 4});
				// Time for the new tiles, and for one look on a slow machine.
				await page.waitForTimeout(700);
				const contrast = await contrastOnScreen(page);
				assert.ok(contrast >= 4.4, `${contrast} after ${step} steps`);
				const now = await boxOf(page);
				assert.ok(Math.abs(now.x - before.x) < 1.5 && Math.abs(now.y - before.y) < 1.5, 'the title moved with the map');
			}
			await page.waitForTimeout(200);
			await page.mouse.up();
			await rest(page);
			assert.ok((await last(page)).busy < 0.05);
			assert.ok(await contrastOnScreen(page) > 10);
		});

		on(version, 'where there is no calm place, a sheet helps', async (page) => {
			await start(page, 'streets');
			await page.evaluate(() => { window.title = window.words('Streets everywhere'); });
			await rest(page);
			const place = await last(page);
			assert.ok(place.sheet > 0.3 && place.sheet < 1, JSON.stringify(place));
			assert.ok(await contrastOnScreen(page) >= 4.5);
			// The zoom keys stand in the same corner.
			assert.ok(apart(await boxOf(page), await page.locator('.leaflet-control-zoom').boundingBox()));

			await page.evaluate(() => { window.title.options.sheet = false; window.title.look(); });
			assert.equal((await last(page)).sheet, 0);
		});

		on(version, 'words step aside for a popup, a marker and a control', async (page) => {
			await start(page, 'chess');
			await page.evaluate(() => { window.title = window.words('Make way', {position: 'center'}); });
			await rest(page);
			const middle = box => [box.x + box.width / 2, box.y + box.height];
			await page.evaluate(([x, y]) => new window.L.Popup({autoPan: false}).setLatLng(window.map.containerPointToLatLng([x, y])).setContent('A popup<br>with two lines').openOn(window.map), middle(await boxOf(page)));
			await rest(page);
			assert.ok(apart(await boxOf(page), await page.locator('.leaflet-popup').boundingBox()), 'the popup is covered');
			await page.evaluate(([x, y]) => new window.L.Marker(window.map.containerPointToLatLng([x, y])).addTo(window.map), middle(await boxOf(page)));
			await rest(page);
			assert.ok(apart(await boxOf(page), await page.locator('.leaflet-marker-icon').boundingBox()), 'the marker is covered');
		});

		on(version, 'names go with the map, keep out of each other\'s way and are gone when their place is', async (page) => {
			await start(page, 'chess');
			await page.evaluate(() => {
				const near = window.map.containerPointToLatLng([400, 250]);
				window.names = ['First name', 'Second name', 'Third name'].map(name => window.words(name, {near, reach: 200}));
				new window.L.Marker(near).addTo(window.map);
			});
			await rest(page);
			const boxes = () => Promise.all([0, 1, 2].map(i => page.locator('.leaflet-calm-spot').nth(i).boundingBox()));
			const before = await boxes();
			assert.ok(apart(before[0], before[1]) && apart(before[0], before[2]) && apart(before[1], before[2]), JSON.stringify(before));
			for (const box of before) { assert.ok(Math.hypot(box.x + box.width / 2 - 400, box.y + box.height / 2 - 250) < 215); }

			const follow = async (way) => {
				const to = await page.evaluate(() => window.map.latLngToContainerPoint(window.names[0].options.near));
				(await boxes()).forEach((box, i) => {
					const [left, top] = [box.x - before[i].x - (to.x - 400), box.y - before[i].y - (to.y - 250)];
					assert.ok(Math.abs(left) < 1.5 && Math.abs(top) < 1.5, `name ${i + 1} did not go with the map ${way}, but stands ${left}, ${top} from there`);
				});
			};
			// Small steps first: names that stand side by side should not think that they run into each other.
			for (const [x, y] of [[-7, -4], [9, 5], [-12, -3], [6, 8]]) {
				await page.mouse.move(700, 450);
				await page.mouse.down();
				await page.mouse.move(700 + x, 450 + y, {steps: 3});
				await page.waitForTimeout(200);
				await page.mouse.up();
				await rest(page);
				await follow(`by ${x}, ${y}`);
			}
			await page.mouse.move(700, 450);
			await page.mouse.down();
			await page.mouse.move(600, 400, {steps: 5});
			await follow('under the mouse');
			await page.waitForTimeout(200);
			await page.mouse.up();
			await rest(page);
			await page.evaluate(() => window.map.setView([0, 60], 5, {animate: false}));
			await rest(page);
			assert.deepEqual(await page.evaluate(() => window.names.map(name => getComputedStyle(name.getElement()).visibility)), ['hidden', 'hidden', 'hidden']);
			await page.evaluate(() => window.map.setView([0, 0], 6));
			await rest(page);
			assert.deepEqual(await page.evaluate(() => window.names.map(name => getComputedStyle(name.getElement()).visibility)), ['visible', 'visible', 'visible']);
		});

		on(version, 'a map that cannot be read gets a strong sheet and one warning', async (page, messages) => {
			await start(page, 'chess', {crossOrigin: false}, {}, closed);
			await page.evaluate(() => { window.title = window.words('Unseen'); });
			await rest(page);
			await page.evaluate(() => window.title.look().look());
			const place = await last(page);
			assert.equal(place.contrast, null);
			assert.ok(place.sheet > 0.6);
			assert.ok(await contrastOnScreen(page) >= 4.5);
			assert.ok(apart(await boxOf(page), await page.locator('.leaflet-control-zoom').boundingBox()));
			assert.equal(messages.filter(message => message.includes('crossOrigin')).length, 1);

			await page.evaluate((url) => {
				window.tiles.remove();
				new window.L.TileLayer(url, {crossOrigin: true}).addTo(window.map);
			}, `${open.address}/chess/{z}/{x}/{y}.png`);
			await rest(page);
			assert.ok((await last(page)).contrast > 10);
		});

		on(version, 'shapes, pictures, opacity and CSS filters count as ground', async (page) => {
			await start(page, 'chess');
			const everywhere = [[-80, -170], [80, 170]];
			await page.evaluate((everywhere) => {
				window.title = window.words('On top');
				window.cover = new window.L.Rectangle(everywhere, {stroke: false, fillColor: '#fff', fillOpacity: 1}).addTo(window.map);
			}, everywhere);
			await rest(page);
			assert.equal((await last(page)).ink, '#111');
			assert.ok((await last(page)).contrast > 15 && await contrastOnScreen(page) > 15);

			await page.evaluate((everywhere) => {
				window.cover.remove();
				window.cover = new window.L.Rectangle(everywhere, {stroke: false, fillColor: '#ffff80', fillOpacity: 1, renderer: new window.L.Canvas()}).addTo(window.map);
			}, everywhere);
			await rest(page);
			assert.equal((await last(page)).ink, '#111');
			assert.ok(await contrastOnScreen(page) > 15);

			await page.evaluate(([everywhere, url]) => {
				window.cover.remove();
				window.tiles.setOpacity(0.05);
				window.cover = new window.L.ImageOverlay(url, everywhere, {crossOrigin: true, opacity: 0.02}).addTo(window.map);
			}, [everywhere, `${open.address}/streets/1/1/1.png`]);
			await rest(page);
			assert.equal((await last(page)).ink, '#111');
			assert.ok(await contrastOnScreen(page) > 8);

			await page.evaluate(() => {
				window.cover.remove();
				window.tiles.setOpacity(1);
				window.map.getPane('tilePane').style.filter = 'invert(1)';
				window.title.look();
			});
			await rest(page);
			const place = await last(page);
			assert.ok(place.ink === '#111' && (place.contrast > 10 || place.sheet > 0.6), JSON.stringify(place));
			assert.ok(await contrastOnScreen(page) >= 4.5);
		});

		on(version, 'links in the words work, and the map can be dragged through them', async (page) => {
			await start(page, 'chess');
			await page.evaluate(() => {
				window.clicks = 0;
				window.map.on('click', () => window.clicks++);
				window.words('Words with <a href="#there">a link</a> in them', {position: 'center'});
			});
			await rest(page);
			await page.locator('.leaflet-calm-spot a').click();
			assert.equal(new URL(page.url()).hash, '#there');
			assert.equal(await page.evaluate(() => window.clicks), 0);
			const {x, y, height} = await boxOf(page);
			const center = () => page.evaluate(() => window.map.getCenter().lng);
			const before = await center();
			await page.mouse.move(x + 20, y + height / 2);
			await page.mouse.down();
			await page.mouse.move(x - 80, y, {steps: 5});
			await page.waitForTimeout(150);
			await page.mouse.up();
			assert.ok(await center() > before);
		});

		on(version, 'new words, another size of the map, quiet people, and nothing left behind', async (page) => {
			await page.emulateMedia({reducedMotion: 'reduce'});
			await start(page, 'chess');
			await page.evaluate(() => { window.title = window.words('Short', {position: 'bottomright', className: 'mine'}); });
			await rest(page);
			await page.evaluate(() => window.title.setContent('Now there are many more words than before, so many that they need several lines on a narrow map'));
			assert.equal(await page.locator('.leaflet-calm-spot.mine').evaluate(element => element.style.transitionProperty), 'none');
			await page.evaluate(() => {
				window.map.getContainer().style.width = '320px';
				window.map.invalidateSize();
			});
			await rest(page);
			const box = await boxOf(page);
			assert.ok(box.x >= 11 && box.x + box.width <= 309, JSON.stringify(box));
			await page.addStyleTag({content: '.mine { max-width: 150px; padding: 0 }'});
			assert.ok((await boxOf(page)).width <= 150, 'the style of the page has no effect');
			assert.equal(await page.locator('.mine').evaluate(element => getComputedStyle(element).paddingLeft), '0px');
			await page.evaluate(() => window.title.look());

			const left = await page.evaluate(async () => {
				window.title.remove();
				const count = window.places.length;
				window.map.panBy([50, 50], {animate: false});
				await new Promise((resolve) => { setTimeout(resolve, 400); });
				return [document.querySelectorAll('.leaflet-calm-spot').length, window.places.length - count];
			});
			assert.deepEqual(left, [0, 0]);
			await page.evaluate(() => window.title.addTo(window.map));
			await rest(page);
			assert.ok(await contrastOnScreen(page) >= 4.5);
			await page.evaluate(() => window.map.remove());
		});

		test(`Leaflet ${version}: the script build adds to L`, async () => {
			const page = await browser.newPage();
			await page.goto(`${open.address}/test/global.html?v=${version}`);
			const found = await page.evaluate(() => {
				const {L} = window;
				const map = new (L.LeafletMap ?? L.Map)('map', {center: [0, 0], zoom: 3});
				const title = (L.calmSpot ? L.calmSpot('Words') : new L.CalmSpot('Words')).addTo(map);
				return [title instanceof L.Layer, title.getElement().textContent, typeof L.calmSpot];
			});
			assert.deepEqual(found, [true, 'Words', version === 1 ? 'function' : 'undefined']);
			await page.close();
		});
	}
}
