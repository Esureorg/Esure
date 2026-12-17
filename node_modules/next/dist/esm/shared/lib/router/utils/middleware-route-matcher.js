import { matchHas } from './prepare-destination';
export function getMiddlewareRouteMatcher(matchers) {
    return (pathname, req, query)=>{
        for (const matcher of matchers){
            const routeMatch = new RegExp(matcher.regexp).exec(pathname);
            if (!routeMatch) {
                continue;
            }
            if (matcher.has || matcher.missing) {
                // Test every value of a repeated query key so that a duplicate can't
                // skip the Proxy for a handler that reads a different value.
                const hasParams = matchHas(req, query, matcher.has, matcher.missing, 'every-value');
                if (!hasParams) {
                    continue;
                }
            }
            return true;
        }
        return false;
    };
}

//# sourceMappingURL=middleware-route-matcher.js.map