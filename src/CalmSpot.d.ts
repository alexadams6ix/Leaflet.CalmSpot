import {type LatLngExpression, Layer, type LayerOptions, type Point} from 'leaflet';

export interface CalmSpotOptions extends LayerOptions {
	/** Colours the words may take. Default: `['#111', '#fff']`. */
	inks?: string[];
	/** The part of the view a title likes. Default: `'topleft'`. */
	position?: 'topleft' | 'top' | 'topright' | 'left' | 'center' | 'right' | 'bottomleft' | 'bottom' | 'bottomright';
	/** The place on the map that a name belongs to. Used instead of `position`. */
	near?: LatLngExpression | null;
	/** How strongly the words hold to `position` or `near`: 0 not at all, 1 hardly ever elsewhere. Default: 0.35. */
	pull?: number;
	/** Pixels the middle of the words may be away from there. Default: no limit. */
	reach?: number;
	/** Pixels to keep free at the edge of the map. Default: 12. */
	margin?: number;
	/** Put a see-through sheet under the words where the ground is too restless without it. Default: true. */
	sheet?: boolean;
	/** CSS selector of everything in the map that the words must not cover. Default: markers, controls, popups and tooltips. */
	avoid?: string;
	/** Added to the class `leaflet-calm-spot`. */
	className?: string;
}

/** What the event `place` tells. */
export interface CalmSpotPlace {
	/** Upper left corner of the words in pixels of the view. */
	point: Point;
	/** The colour from `inks` that was taken. */
	ink: string;
	/** Strength of the sheet, 0 to 1. */
	sheet: number;
	/** Contrast in the worst spot under the words, before the sheet. Null when the map cannot be read. */
	contrast: number | null;
	/** 0 for a flat ground, 1 for the middle of a city. Null when the map cannot be read. */
	busy: number | null;
}

/** Words on a map that look for a calm place, and for the colour that can be read there. */
export class CalmSpot extends Layer {
	constructor(content: string | HTMLElement, options?: CalmSpotOptions);
	options: CalmSpotOptions;
	/** The element that holds the words, once the layer has been on a map. */
	getElement(): HTMLElement | undefined;
	/** New words. They look for their place at once. */
	setContent(content: string | HTMLElement): this;
	/** Looks at the map again. Needed only after a change that Leaflet does not tell about, such as new colours in a layer. */
	look(): this;
}
