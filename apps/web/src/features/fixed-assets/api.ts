import type { FixedAssetsApi } from './types';
import { httpApi } from './api-http';
import { staticApi } from './api-static';

export { ApiRequestError } from './api-http';

export const IS_STATIC = import.meta.env.VITE_STATIC === '1';

export const api: FixedAssetsApi = IS_STATIC ? staticApi : httpApi;
