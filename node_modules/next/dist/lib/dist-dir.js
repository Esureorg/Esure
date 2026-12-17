"use strict";
Object.defineProperty(exports, "__esModule", {
    value: true
});
0 && (module.exports = {
    InvalidDistDirError: null,
    ReservedDistDirError: null,
    verifyDistDir: null
});
function _export(target, all) {
    for(var name in all)Object.defineProperty(target, name, {
        enumerable: true,
        get: all[name]
    });
}
_export(exports, {
    InvalidDistDirError: function() {
        return InvalidDistDirError;
    },
    ReservedDistDirError: function() {
        return ReservedDistDirError;
    },
    verifyDistDir: function() {
        return verifyDistDir;
    }
});
const _nodepath = /*#__PURE__*/ _interop_require_wildcard(require("node:path"));
const _constants = require("../shared/lib/constants");
function _getRequireWildcardCache(nodeInterop) {
    if (typeof WeakMap !== "function") return null;
    var cacheBabelInterop = new WeakMap();
    var cacheNodeInterop = new WeakMap();
    return (_getRequireWildcardCache = function(nodeInterop) {
        return nodeInterop ? cacheNodeInterop : cacheBabelInterop;
    })(nodeInterop);
}
function _interop_require_wildcard(obj, nodeInterop) {
    if (!nodeInterop && obj && obj.__esModule) {
        return obj;
    }
    if (obj === null || typeof obj !== "object" && typeof obj !== "function") {
        return {
            default: obj
        };
    }
    var cache = _getRequireWildcardCache(nodeInterop);
    if (cache && cache.has(obj)) {
        return cache.get(obj);
    }
    var newObj = {
        __proto__: null
    };
    var hasPropertyDescriptor = Object.defineProperty && Object.getOwnPropertyDescriptor;
    for(var key in obj){
        if (key !== "default" && Object.prototype.hasOwnProperty.call(obj, key)) {
            var desc = hasPropertyDescriptor ? Object.getOwnPropertyDescriptor(obj, key) : null;
            if (desc && (desc.get || desc.set)) {
                Object.defineProperty(newObj, key, desc);
            } else {
                newObj[key] = obj[key];
            }
        }
    }
    newObj.default = obj;
    if (cache) {
        cache.set(obj, newObj);
    }
    return newObj;
}
/** Directories under the application root whose contents Next.js serves over HTTP. */ const SERVED_STATIC_ROOTS = [
    {
        name: _constants.CLIENT_PUBLIC_FILES_PATH,
        errorUrl: 'https://nextjs.org/docs/messages/can-not-output-to-public'
    },
    {
        name: 'static',
        errorUrl: 'https://nextjs.org/docs/messages/can-not-output-to-static'
    }
];
class InvalidDistDirError extends Error {
    constructor(distDir, appDir, workspaceRoot){
        super(`The configured distDir should be inside of the application directory ` + `or the workspace containing it, and must not contain the application ` + `directory itself:\n\n` + `  distDir:        ${distDir}\n` + `  application:    ${appDir}\n` + `  workspace root: ${workspaceRoot}\n\n` + `Read more: https://nextjs.org/docs/messages/invalid-dist-dir`);
        this.name = 'InvalidDistDirError';
    }
}
class ReservedDistDirError extends Error {
    constructor(reservedDirName, errorUrl, distDir, reservedDir){
        const resolvedPaths = distDir === reservedDir ? '' : `\n\n  distDir:   ${distDir}\n  reserved:  ${reservedDir}`;
        super(`The '${reservedDirName}' directory is reserved in Next.js and can not ` + `be set as the 'distDir' or contain it. Next.js serves that directory ` + `over HTTP, so build output written there exposes private artifacts ` + `such as the Server Actions encryption key.` + `${resolvedPaths}\n\n` + `Read more: ${errorUrl}`);
        this.name = 'ReservedDistDirError';
    }
}
/** Whether `descendant` is strictly inside `ancestor`. */ // TODO: Account for symlinks when validating containment.
function isStrictlyInside(ancestor, descendant) {
    const relative = _nodepath.relative(_nodepath.resolve(ancestor), descendant);
    return relative !== '' && relative !== '..' && !relative.startsWith('..' + _nodepath.sep) && !_nodepath.isAbsolute(relative);
}
function verifyDistDir(distDir, appDir, workspaceRoot) {
    const resolvedDistDir = _nodepath.resolve(distDir);
    const resolvedAppDir = _nodepath.resolve(appDir);
    const resolvedWorkspaceRoot = _nodepath.resolve(workspaceRoot);
    const isInsideBoundary = isStrictlyInside(resolvedAppDir, resolvedDistDir) || isStrictlyInside(resolvedWorkspaceRoot, resolvedDistDir);
    const containsApp = resolvedDistDir === resolvedAppDir || isStrictlyInside(resolvedDistDir, resolvedAppDir);
    if (!isInsideBoundary || containsApp) {
        throw new InvalidDistDirError(resolvedDistDir, resolvedAppDir, resolvedWorkspaceRoot);
    }
    for (const { name, errorUrl } of SERVED_STATIC_ROOTS){
        const servedRoot = _nodepath.join(resolvedAppDir, name);
        if (resolvedDistDir === servedRoot || isStrictlyInside(servedRoot, resolvedDistDir)) {
            throw new ReservedDistDirError(name, errorUrl, resolvedDistDir, servedRoot);
        }
    }
}

//# sourceMappingURL=dist-dir.js.map