import * as react from 'react/jsx-dev-runtime';
import { say } from './say';
export type { JSX } from 'react/jsx-dev-runtime';
export const Fragment = react.Fragment;
export const jsxDEV: typeof react.jsxDEV = (type, props, ...rest) => react.jsxDEV(type, say(type, props), ...rest);
