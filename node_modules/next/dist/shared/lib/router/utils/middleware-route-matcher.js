"use strict";
Object.defineProperty(exports, "__esModule", {
    value: true
});
Object.defineProperty(exports, "getMiddlewareRouteMatcher", {
    enumerable: true,
    get: function() {
        return getMiddlewareRouteMatcher;
    }
});
const _preparedestination = require("./prepare-destination");
function getMiddlewareRouteMatcher(matchers) {
    return (pathname, req, query)=>{
        for (const matcher of matchers){
            const routeMatch = new RegExp(matcher.regexp).exec(pathname);
            if (!routeMatch) {
                continue;
            }
            if (matcher.has || matcher.missing) {
                // Test every value of a repeated query key so that a duplicate can't
                // skip the Proxy for a handler that reads a different value.
                const hasParams = (0, _preparedestination.matchHas)(req, query, matcher.has, matcher.missing, 'every-value');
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