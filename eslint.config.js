import config from 'eslint-config-mourner';

export default [
	...config,
	{rules: {'@stylistic/indent': ['error', 'tab'], '@stylistic/no-tabs': 'off'}},
	{ignores: ['dist/']}
];
