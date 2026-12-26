// Paints what a map shows into a small picture whose pixels can be read.

/** Longest side of that picture. Enough to tell a road from a field, small enough for several looks a second. */
const LONGEST = 480;

/** Something on the map refuses to be read. */
export class Unreadable extends Error {}

/** Black beside white, two pixels to a square: all that a ground may be when nobody can look at it. */
export function unknownPicture(cols, rows) {
	const width = 2 * cols;
	const height = 2 * rows;
	const data = new Uint8ClampedArray(4 * width * height).fill(255);
	for (let i = 0; i < width * height; i++) {
		if ((i + Math.floor(i / width)) % 2) { data.fill(0, 4 * i, 4 * i + 3); }
	}
	return {data, width, height};
}

let filters;

/** Not every browser that knows the word can do it, so this one has to show that it turns white into black. */
function paintsFilters() {
	if (filters === undefined) {
		const white = document.createElement('canvas');
		white.width = white.height = 4;
		white.getContext('2d').fillStyle = '#fff';
		white.getContext('2d').fillRect(0, 0, 4, 4);
		const brush = document.createElement('canvas').getContext('2d', {willReadFrequently: true});
		brush.filter = 'invert(1)';
		brush.drawImage(white, 0, 0);
		const [red, , , solid] = brush.getImageData(1, 1, 1, 1).data;
		filters = red < 10 && solid > 245;
	}
	return filters;
}

const number = (value, otherwise) => (Number.isNaN(parseFloat(value)) ? otherwise : parseFloat(value));

export class MapPicture {

	/** @param {HTMLElement} container of the map */
	constructor(container) {
		this._container = container;
	}

	/**
	 * @param {HTMLElement} root the pane that holds all panes
	 * @param {HTMLElement[]} without panes that do not belong to the ground, such as the one with the markers
	 * @returns {{picture: ImageData, scale: number}} scale is the size of one CSS pixel of the map in the picture
	 */
	take(root, without) {
		const {clientWidth, clientHeight} = this._container;
		const scale = Math.min(1, LONGEST / Math.max(clientWidth, clientHeight));
		const canvas = this._canvas ??= document.createElement('canvas');
		canvas.width = Math.max(1, Math.round(clientWidth * scale));
		canvas.height = Math.max(1, Math.round(clientHeight * scale));
		const brush = this._brush = canvas.getContext('2d', {willReadFrequently: true});

		// White, in case the page behind the map shines through.
		brush.fillStyle = '#fff';
		brush.fillRect(0, 0, canvas.width, canvas.height);
		brush.fillStyle = getComputedStyle(this._container).backgroundColor;
		brush.fillRect(0, 0, canvas.width, canvas.height);

		const view = this._container.getBoundingClientRect();
		const zoom = view.width / this._container.offsetWidth;
		this._left = view.left + this._container.clientLeft * zoom;
		this._top = view.top + this._container.clientTop * zoom;
		this._scale = scale / zoom;
		this._without = without;
		try {
			this._paint(root, 1, '');
			return {picture: brush.getImageData(0, 0, canvas.width, canvas.height), scale};
		} catch (error) {
			// A canvas that has once taken in a foreign picture stays closed for good.
			this._canvas = null;
			throw error.name === 'SecurityError' ? new Unreadable('a picture from another website') : error;
		}
	}

	_paint(element, opacity, filter) {
		if (this._without.includes(element)) { return; }
		const style = getComputedStyle(element);
		if (style.display === 'none' || style.visibility === 'hidden') { return; }
		// A tile that is still fading in counts as if it was there already.
		if (!element.classList.contains('leaflet-tile')) { opacity *= number(style.opacity, 1); }
		if (style.filter !== 'none') { filter = `${style.filter} ${filter}`.trim(); }

		const brush = this._brush;
		if (filter && !paintsFilters()) { throw new Unreadable('a map with a CSS filter in this browser'); }
		brush.globalAlpha = opacity;
		brush.filter = filter || 'none';
		brush.globalCompositeOperation = /^(normal|plus-lighter)$/.test(style.mixBlendMode) ? 'source-over' : style.mixBlendMode;

		if (element instanceof HTMLImageElement) {
			if (element.complete && element.naturalWidth) { this._place(element); }
		} else if (element instanceof HTMLVideoElement) {
			if (element.readyState > 1) { this._place(element); }
		} else if (element instanceof HTMLCanvasElement) {
			if (element.width && element.height) { this._paintCanvas(element); }
		} else if (element instanceof SVGElement) {
			this._paintShapes(element, opacity);
		} else {
			[...element.children]
				.map(child => ({child, level: number(getComputedStyle(child).zIndex, 0)}))
				.sort((a, b) => a.level - b.level)
				.forEach(({child}) => this._paint(child, opacity, filter));
		}
	}

	_paintCanvas(canvas) {
		// WebGL throws its picture away as soon as it is on the screen, unless it was told to keep it.
		const gl = !canvas.getContext('2d') && (canvas.getContext('webgl2') || canvas.getContext('webgl'));
		if (gl && !gl.getContextAttributes()?.preserveDrawingBuffer) { throw new Unreadable('a WebGL layer without preserveDrawingBuffer'); }
		this._place(canvas);
	}

	_place(source) {
		const box = source.getBoundingClientRect();
		if (!box.width || !box.height) { return; }
		this._brush.drawImage(source, (box.left - this._left) * this._scale, (box.top - this._top) * this._scale,
			box.width * this._scale, box.height * this._scale);
	}

	/** Lines, polygons and circles as Leaflet draws them: nothing but paths. */
	_paintShapes(svg, opacity) {
		if (svg.querySelector(':not(g, path, defs, title, desc)') || !svg.viewBox?.baseVal) { throw new Unreadable('an SVG that is not made by Leaflet'); }
		const {x, y, width, height} = svg.viewBox.baseVal;
		const box = svg.getBoundingClientRect();
		if (!width || !height) { return; }
		const brush = this._brush;
		brush.save();
		brush.translate((box.left - this._left) * this._scale, (box.top - this._top) * this._scale);
		brush.scale(box.width * this._scale / width, box.height * this._scale / height);
		brush.translate(-x, -y);
		for (const path of svg.querySelectorAll('path')) {
			const style = getComputedStyle(path);
			if (`${style.fill} ${style.stroke}`.includes('url(')) { throw new Unreadable('a shape filled with a pattern'); }
			const shape = new Path2D(path.getAttribute('d') ?? '');
			const strength = opacity * number(style.opacity, 1);
			if (style.fill !== 'none') {
				brush.globalAlpha = strength * number(style.fillOpacity, 1);
				brush.fillStyle = style.fill;
				brush.fill(shape, style.fillRule);
			}
			if (style.stroke !== 'none') {
				brush.globalAlpha = strength * number(style.strokeOpacity, 1);
				brush.strokeStyle = style.stroke;
				brush.lineWidth = number(style.strokeWidth, 1);
				brush.stroke(shape);
			}
		}
		brush.restore();
	}
}
