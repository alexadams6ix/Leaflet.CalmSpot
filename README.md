# Leaflet.CalmSpot

Words on a [Leaflet](https://leafletjs.com) map that find a calm place by themselves, in the colour that can be read there.

A title walks to a quiet part of the view when the map moves, and steps aside for markers, popups and controls. The name of a sea stays on
the water, close to its place, and keeps clear of other names. Works with Leaflet 1.9 and 2.0.

![A map of the Mediterranean is dragged and zoomed. The title and the names of the seas find new places.](pictures/seas.webp)

**[Try it](https://alexadams6ix.github.io/Leaflet.CalmSpot/demo/)** on satellite pictures, city lights, streets and a photo.

## Use

```js
import {CalmSpot} from 'leaflet-calm-spot';

// A title in the lower left part of the view
new CalmSpot('The Mediterranean', {position: 'bottomleft'}).addTo(map);

// A name that belongs to a place on the map
new CalmSpot('Ionian Sea', {near: [37.8, 18.6], reach: 110}).addTo(map);
```

The plugin has to read the pixels of the map, and browsers allow that only when the tile server says yes. So give your tile layer the option
`crossOrigin`. OpenStreetMap and NASA GIBS, for example, allow it.

```js
new TileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {crossOrigin: true}).addTo(map);
```

If something on the map cannot be read, the words stand on a sheet that is strong enough for any ground, and the console says why.

### Install

```
npm install github:alexadams6ix/Leaflet.CalmSpot#1.0.2
```

In a page without a bundler, use an import map:

```html
<script type="importmap">
{
    "imports": {
        "leaflet": "https://cdn.jsdelivr.net/npm/leaflet@2.0.0-beta.6/dist/leaflet.js",
        "leaflet-calm-spot": "https://cdn.jsdelivr.net/gh/alexadams6ix/Leaflet.CalmSpot@1.0.2/src/CalmSpot.js"
    }
}
</script>
```

For Leaflet 1.9 the first line is `https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet-src.esm.js`.

If your page loads Leaflet with a `<script>` tag, take `leaflet-calm-spot-global.js` from the
[latest release](https://github.com/alexadams6ix/Leaflet.CalmSpot/releases/latest) and load it after Leaflet. It adds `L.CalmSpot`, and on
1.9 also `L.calmSpot(content, options)`.

### Style

The words are plain HTML in an element with the class `leaflet-calm-spot`. Set the font, the width and the padding there. The plugin sets
colour, background and position.

```css
.leaflet-calm-spot { font: 600 20px/1.25 system-ui; max-width: 14em; }
```

## Reference

#### new CalmSpot(content, options?)

`content` is HTML text or an element, as in a popup. CalmSpot is a layer: `addTo(map)`, `remove()` and layer groups work as usual.

| Option | Default | |
| --- | --- | --- |
| `position` | `'topleft'` | The part of the view a title likes: `topleft`, `top`, `topright`, `left`, `center`, `right`, `bottomleft`, `bottom` or `bottomright`. |
| `near` | `null` | The place on the map that a name belongs to. The name goes with the map, keeps to the colour of ground that its place has, and is hidden while the place is out of view. Used instead of `position`. |
| `reach` | `Infinity` | How many pixels the middle of the words may be away from there. |
| `pull` | `0.35` | How strongly the words hold to `position` or `near`. 0: not at all, 1: hardly ever elsewhere. |
| `inks` | `['#111', '#fff']` | The colours the words may take. |
| `sheet` | `true` | Put a see-through sheet under the words where the ground is too restless without it. |
| `margin` | `12` | Pixels to keep free at the edge of the map. |
| `avoid` | markers, controls, popups, tooltips | CSS selector of everything in the map that the words must not cover. |
| `className` | `''` | Added to the class of the element. |
| `pane` | `'calmSpotPane'` | The pane of the words. It lies above the markers and below tooltips and popups. |

| Method | |
| --- | --- |
| `setContent(content)` | New words. They look for their place at once. |
| `look()` | Looks at the map again. Needed only after a change that Leaflet does not tell about, such as new colours in a layer. |
| `getElement()` | The element with the words. |

The event `place` is fired after every look: `{point, ink, sheet, contrast, busy}`. `contrast` is the contrast in the worst spot under the
words before the sheet, `busy` goes from 0 for open water to 1 for the middle of a city.

## How it decides

The plugin paints the visible map into a small picture, 480 pixels on its longer side at most, and cuts it into squares whose side is a
third of the font size. For each square it knows how light it is, how far its pixels stray from that, and how much the colour changes from
pixel to pixel.

1. A place is good when one of the inks reaches a contrast of 4.5 in the worst square under the words. That is what
   [WCAG 2.2](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) asks for in normal text.
2. Among good places, a calm one wins over one with more contrast, and a near one over a far one.
3. Where the contrast is too low or the ground too restless, a sheet goes under the words. The plugin tries it out on the pixels and takes
   the weakest that does the job. Against restlessness alone it never takes more than 75%, so that the map still shines through.
4. The words walk for a clearly better place only, and only when the map has come to rest. People who asked their system for less motion see
   them jump.

One look at a map of 1000 × 600 pixels takes 5 to 9 milliseconds on a laptop from 2023. While the map moves, the plugin uses a tenth of
the time at most.

## What it cannot see

- WebGL layers, unless they are made with `preserveDrawingBuffer: true`.
- HTML text and backgrounds inside a layer, and SVG overlays that are not drawn by Leaflet.
- CSS filters on a layer in Safari, which cannot paint them into a canvas.
- Water. It knows colours: the name of a lake stays on blue because its place is blue.

In the first and third case, and with foreign SVG, the words get the strong sheet.

## Tests

`npm test` runs the maths on random pictures, and real maps with Leaflet 1.9 and 2.0 in Chromium. `BROWSERS=firefox,webkit npm test` takes
other browsers, and GitHub runs all three. The contrast of the words is measured in a photo of the screen, also in the middle of a drag.

## Who makes this

The [imagera.ai Team](https://imagera.ai/). We put a lot of words on pictures. The code was written with AI assistance (Claude Code) and
tested as described above. Found a map where the words stand badly?
[Tell us](https://github.com/alexadams6ix/Leaflet.CalmSpot/issues) the address and the zoom.

MIT licence. The map pictures on this page and in the demo come from [NASA GIBS](https://www.earthdata.nasa.gov/gibs) and
[OpenStreetMap](https://www.openstreetmap.org/copyright), the photo was made with Imagera.
