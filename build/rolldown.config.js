export default {
	input: './build/global.js',
	external: ['leaflet'],
	output: {file: './dist/leaflet-calm-spot-global.js', format: 'iife', globals: {leaflet: 'L'}, minify: true}
};
