import type { IncomingMessage } from 'http';
import type { NextParsedUrlQuery } from '../../../../server/request-meta';
import type { RouteHas } from '../../../../lib/load-custom-routes';
import type { BaseNextRequest } from '../../../../server/base-http';
import { type ParsedUrl } from './parse-url';
import type { Params } from '../../../../server/request/params';
/**
 * How `matchHas` evaluates a condition on a query key that is repeated in the
 * request (`?a=1&a=2`, parsed as `a: ['1', '2']`).
 *
 * - `'last-value'`: only the last value is tested. Headers, redirects and
 *   rewrites use this, and their destinations interpolate the capture of that
 *   value.
 * - `'every-value'`: a `has` condition matches when any value matches, and a
 *   `missing` condition counts as present only when every value matches. The
 *   Proxy matcher uses this because a route handler may read the first, the
 *   last or all values of a repeated key: the Proxy has to run whenever any
 *   value would require it, and may only be skipped when every value allows
 *   it. Otherwise appending a benign duplicate, as in
 *   `?resource=private&resource=public`, would skip a Proxy that guards
 *   `resource=private`. Each value is tested like the value of a key that
 *   occurs once, so an empty value never matches.
 *
 * `@next/routing` has the same two modes, except that its single-value mode
 * tests the first value (`URLSearchParams.get`), a pre-existing difference
 * between the two routers.
 */
export type RepeatedValueMode = 'last-value' | 'every-value';
export declare function matchHas(req: Pick<BaseNextRequest, 'headers' | 'cookies'> | Pick<IncomingMessage, 'headers'>, query: Params, has?: RouteHas[], missing?: RouteHas[], repeatedValues?: RepeatedValueMode): false | Params;
export declare function compileNonPath(value: string, params: Params): string;
export declare function parseDestination(args: {
    destination: string;
    params: Readonly<Params>;
    query: Readonly<NextParsedUrlQuery>;
}): ParsedUrl;
export declare function prepareDestination(args: {
    appendParamsToQuery: boolean;
    destination: string;
    params: Params;
    query: NextParsedUrlQuery;
}): {
    newUrl: string;
    destQuery: import("querystring").ParsedUrlQuery;
    parsedDestination: ParsedUrl;
};
