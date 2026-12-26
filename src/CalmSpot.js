import * as L from 'leaflet';
import {Ground, isLight, lightOf} from './ground.js';
import {MapPicture, unknownPicture, Unreadable} from './MapPicture.js';

/** Milliseconds between two looks while the map moves, and of rest before the words may walk. */
const PAUSE = 120;

/** How much better a new place has to be before the words walk there. Keeps them from wandering about. */
const PATIENCE = 0.1;

/** In :where(), so that any rule of the page is stronger. */
const LOOKS = `:where(.leaflet-calm-spot) {
	box-sizing: border-box; padding: .4em .6em; border-radius: .3em;
	-webkit-print-color-adjust: exact; print-color-adjust: exact;
}`;

/** Words on a map that look for a calm place, and for the colour that can be read there. */
export class CalmSpot extends L.Layer {

	/**
	 * @param {string | HTMLElement} content
	 * @param {object} [options]
	 */
	constructor(content, options) {
		super();
		L.Util.setOptions(this, options);
		this._content = content;
	}

	onAdd(map) {
		if (!this._box) { this._build(); }
		this._pane = map.getPane(this.options.pane) ?? map.createPane(this.options.pane);
		// Above the markers, below tooltips and popups.
		this._pane.style.zIndex ||= 620;
		this._pane.style.pointerEvents = 'none';
		if (!this._pane.querySelector(':scope > style')) {
			const style = document.createElement('style');
			style.textContent = LOOKS;
			this._pane.append(style);
		}
		this._pane.append(this._frame);
		this._picture = new MapPicture(map.getContainer());
		this._cost = 0;
		map.eachLayer(layer => layer.on('load', this._soon, this));
		this.look();
		return this;
	}

	onRemove(map) {
		map.eachLayer(layer => layer.off('load', this._soon, this));
		clearTimeout(this._timer);
		this._frame.remove();
		this._picture = null;
		this._place = null;
		this._travels = false;
		return this;
	}

	getEvents() {
		return {
			movestart: this._leaving,
			move: this._moving,
			moveend: this._arriving,
			zoomstart: this._zooming,
			resize: this._soon,
			popupopen: this._soon,
			popupclose: this._soon,
			layeradd: this._layerAdded,
			layerremove: this._layerRemoved
		};
	}

	getElement() {
		return this._box;
	}

	/** New words. They look for their place at once. */
	setContent(content) {
		this._content = content;
		if (this._box) { this._fill(); }
		return this.look();
	}

	/** Looks at the map again. Needed only after a change that Leaflet does not tell about, such as new colours in a layer. */
	look() {
		clearTimeout(this._timer);
		if (!this._map) { return this; }
		this._keepUp();
		const view = this._see();
		if (!view) { return this; }
		const best = view.ground.best(view.wish);
		const here = this._place && this._here(view);
		return here?.inside && here.score + PATIENCE >= best.score ? this._paint(view, here) : this._stand(view, best);
	}

	_build() {
		// The frame marks the corner of the view, the box walks inside it.
		this._frame = document.createElement('div');
		this._frame.style.cssText = 'position: absolute; left: 0; top: 0; height: 0';
		this._box = document.createElement('div');
		this._box.className = `leaflet-calm-spot ${this.options.className}`.trim();
		this._box.style.cssText = 'position: absolute; left: 0; top: 0';
		this._frame.append(this._box);
		this._lights = this.options.inks.map(ink => lightOf(readColor(ink)));
		this._fill();
	}

	_fill() {
		if (this._content instanceof HTMLElement) {
			this._box.replaceChildren(this._content);
		} else {
			this._box.innerHTML = this._content ?? '';
		}
		// The map can be dragged through the words, but links in them work.
		for (const control of this._box.querySelectorAll('a, button, input, select, textarea, summary')) {
			control.style.pointerEvents = 'auto';
			L.DomEvent.disableClickPropagation(control);
		}
	}

	_layerAdded({layer}) {
		layer.on('load', this._soon, this);
		if (layer !== this) { this._soon(); }
	}

	_layerRemoved({layer}) {
		layer.off('load', this._soon, this);
		this._soon();
	}

	_leaving() {
		this._travels = true;
	}

	_arriving() {
		this._travels = false;
		this._soon();
	}

	/** Something has changed. When the map has come to rest, the words may walk. */
	_soon() {
		if (this._travels) {
			this._moving();
			return;
		}
		clearTimeout(this._timer);
		this._timer = setTimeout(() => this.look(), PAUSE);
	}

	/** While the map moves, names go with their place. A title keeps its place on the screen, and stays readable there. */
	_moving() {
		if (this.options.near) { return; }
		this._keepUp();
		clearTimeout(this._timer);
		// Never more than a tenth of the time.
		const wait = Math.max(PAUSE, 10 * this._cost) - (performance.now() - this._lastLook);
		if (wait > 0) {
			this._timer = setTimeout(() => this._stay(), wait);
		} else {
			this._stay();
		}
	}

	_stay() {
		// The sheet for a map that cannot be read suits any ground.
		const view = this._place?.known && this._see();
		if (!view) { return; }
		const here = this._here(view);
		if (here.inside) { this._paint(view, here); } else { this._stand(view, here); }
	}

	/** The place of a name means nothing on another scale. */
	_zooming() {
		if (!this.options.near) { return; }
		this._box.style.visibility = 'hidden';
		this._place = null;
	}

	/** Puts the frame into the corner of the view, wherever the map has gone, and leaves the box where it is. */
	_keepUp() {
		const map = this._map;
		if (this._place && this.options.near) {
			const drift = map.layerPointToContainerPoint(L.DomUtil.getPosition(this._frame));
			// Without a drift, the words may be on their way to a new place.
			if (drift.x || drift.y) {
				this._place.x += drift.x;
				this._place.y += drift.y;
				this._box.style.transition = 'none';
				this._box.style.transform = `translate(${this._place.x}px, ${this._place.y}px)`;
			}
		}
		L.DomUtil.setPosition(this._frame, map.containerPointToLayerPoint([0, 0]));
	}

	/** The ground as it is now, and what the words want from it. Null when there is nothing to see or to show. */
	_see() {
		this._lastLook = performance.now();
		const {options: {position, near, margin, pull, reach}, _box: box, _map: map} = this;
		const size = map.getSize();
		if (near && !map.getBounds().contains(near)) {
			this._zooming();
			return null;
		}
		if (!size.x || !size.y || !box.offsetWidth) { return null; }

		// Three squares to the height of a line.
		const third = parseFloat(getComputedStyle(box).fontSize) / 3;
		const photo = this._photograph();
		const side = photo ? Math.max(2, Math.round(third * photo.scale)) : 2;
		const step = photo ? side / photo.scale : third;
		const edge = Math.ceil(margin / step);
		const squares = Math.floor(size.x / step);
		// The words can be as wide as the squares between the edges, and no wider.
		this._frame.style.width = `${Math.floor(Math.max(0, squares - 2 * edge) * step)}px`;
		const ground = new Ground(photo?.picture ?? unknownPicture(Math.max(1, squares), Math.max(1, Math.floor(size.y / step))), side);
		const {x, y} = near ? map.latLngToContainerPoint(near) : {
			x: position.includes('left') ? 0 : position.includes('right') ? size.x : size.x / 2,
			y: position.includes('top') ? 0 : position.includes('bottom') ? size.y : size.y / 2
		};
		const square = [x / step, y / step];
		const others = this._others();
		return {ground, step, others, known: Boolean(photo), wish: {
			cols: Math.ceil(box.offsetWidth / step),
			rows: Math.ceil(box.offsetHeight / step),
			edge,
			inks: this._lights,
			taken: squaresOf(others, ground, step),
			near: square,
			pull,
			reach: reach / step,
			// The name of a sea keeps to the water.
			like: near && photo ? ground.color(square) : null
		}};
	}

	/** A picture of the map without anything that stands on it. Null when a part cannot be read. */
	_photograph() {
		const {mapPane, markerPane, shadowPane, tooltipPane, popupPane} = this._map.getPanes();
		try {
			return this._picture.take(mapPane, [this._pane, markerPane, shadowPane, tooltipPane, popupPane]);
		} catch (error) {
			if (!(error instanceof Unreadable)) { throw error; }
			if (!this._warned) {
				console.warn(`Leaflet.CalmSpot cannot read ${error.message}, so the words stand on a sheet. Tile layers need the option {crossOrigin: true}.`);
			}
			this._warned = true;
			return null;
		}
	}

	/** Everything the words should not cover, as [x, y, width, height] in the view. */
	_others() {
		const container = this._map.getContainer();
		const view = container.getBoundingClientRect();
		const zoom = view.width / container.offsetWidth;
		const elements = this.options.avoid ? [...container.querySelectorAll(this.options.avoid)] : [];
		const boxes = elements.map((element) => {
			const {left, top, width, height} = element.getBoundingClientRect();
			return [left - view.left, top - view.top, width, height].map(value => value / zoom);
		});
		// Others of its kind count where they are going, not where they are on the way.
		this._map.eachLayer((layer) => {
			if (layer === this || !(layer instanceof CalmSpot) || !layer._place) { return; }
			layer._keepUp();
			boxes.push([layer._place.x, layer._place.y, layer._box.offsetWidth, layer._box.offsetHeight]);
		});
		return boxes;
	}

	/** What the ground is like where the words are. They are no longer inside when the map has become smaller, or has moved on with a name. */
	_here({ground, step, wish, others}) {
		const {_place: {x, y, ink}, _box: {offsetWidth, offsetHeight}} = this;
		// A name can stand between the squares. They have moved then, and not the ground under it, so the better block counts.
		const around = place => [...new Set([Math.floor(place / step + 0.01), Math.ceil(place / step - 0.01)])];
		const blocks = around(x).flatMap(col => around(y).map((row) => {
			const block = ground.look({...wish, taken: null}, col, row, ink);
			return {...block, inside: block.col === col && block.row === row};
		}));
		const here = blocks.reduce((a, b) => ((b.inside - a.inside || b.score - a.score) > 0 ? b : a));
		// Measured in pixels. In squares, two names side by side would seem to touch as soon as the map moves them by half a square.
		const shared = (from, size, left, width) => Math.max(0, Math.min(from + size, left + width) - Math.max(from, left));
		const pixels = others.map(([left, top, width, height]) => shared(x, offsetWidth, left, width) * shared(y, offsetHeight, top, height));
		const covers = pixels.reduce((sum, part) => sum + part, 0) / (offsetWidth * offsetHeight);
		if (covers > 0.02) { here.score -= 1 + 4 * covers; }
		return here;
	}

	/** Sends the words to a place. */
	_stand(view, place) {
		const walks = this._place && !matchMedia('(prefers-reduced-motion: reduce)').matches;
		this._place = {x: place.col * view.step, y: place.row * view.step};
		this._box.style.transition = walks ? 'transform .4s ease' : 'none';
		this._box.style.transform = `translate(${this._place.x}px, ${this._place.y}px)`;
		return this._paint(view, place);
	}

	/** Gives the words the ink and the sheet for the place where they are. */
	_paint({ground, known}, place) {
		const {inks, sheet} = this.options;
		const strength = sheet ? ground.sheet(place, this._lights) / 255 : 0;
		const shade = isLight(this._lights[place.ink]) ? 0 : 255;
		Object.assign(this._place, {ink: place.ink, known});
		Object.assign(this._box.style, {
			visibility: '',
			color: inks[place.ink],
			backgroundColor: `rgba(${shade}, ${shade}, ${shade}, ${strength})`
		});
		this._cost = performance.now() - this._lastLook;
		return this.fire('place', {
			point: new L.Point(this._place.x, this._place.y),
			ink: inks[place.ink],
			sheet: strength,
			contrast: known ? place.contrast : null,
			busy: known ? place.busy : null
		});
	}
}

// 1.x keeps defaults on the prototype. Without a copy of its own the class would change those of every layer.
if (L.version.startsWith('1.')) { CalmSpot.prototype.options = Object.create(L.Layer.prototype.options); }

CalmSpot.mergeOptions({
	inks: ['#111', '#fff'],
	position: 'topleft',
	near: null,
	pull: 0.35,
	reach: Infinity,
	margin: 12,
	sheet: true,
	avoid: '.leaflet-marker-icon, .leaflet-control, .leaflet-popup, .leaflet-tooltip',
	className: '',
	pane: 'calmSpotPane'
});

/** 1 for every square that one of the boxes touches. */
function squaresOf(boxes, {cols, rows}, step) {
	const taken = new Uint8Array(cols * rows);
	for (const [x, y, width, height] of boxes) {
		const left = Math.min(cols, Math.max(0, Math.floor(x / step)));
		const right = Math.max(left, Math.min(cols, Math.ceil((x + width) / step)));
		const bottom = Math.min(rows, Math.ceil((y + height) / step));
		for (let row = Math.max(0, Math.floor(y / step)); row < bottom; row++) { taken.fill(1, row * cols + left, row * cols + right); }
	}
	return taken;
}

function readColor(color) {
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = 1;
	const brush = canvas.getContext('2d');
	brush.fillStyle = color;
	brush.fillRect(0, 0, 1, 1);
	return brush.getImageData(0, 0, 1, 1).data;
}
