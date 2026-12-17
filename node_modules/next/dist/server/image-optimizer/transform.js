// WARNING: This module is publicly exposed as
// `next/experimental/image-optimizer-transform` and consumed outside this repo,
// so its location and export surface are a stable contract. Please keep this
// module lightweight with very few imports since it runs in a child process.
// Please do NOT add new imports without considering their impact on its
// dependency graph.
"use strict";
Object.defineProperty(exports, "__esModule", {
    value: true
});
0 && (module.exports = {
    ImageError: null,
    getMaxAge: null,
    getSharp: null,
    imageOptimizerTransform: null
});
function _export(target, all) {
    for(var name in all)Object.defineProperty(target, name, {
        enumerable: true,
        get: all[name]
    });
}
_export(exports, {
    ImageError: function() {
        return _imageerror.ImageError;
    },
    getMaxAge: function() {
        return _getmaxage.getMaxAge;
    },
    getSharp: function() {
        return _sharp.getSharp;
    },
    imageOptimizerTransform: function() {
        return imageOptimizerTransform;
    }
});
const _isanimated = /*#__PURE__*/ _interop_require_default(require("next/dist/compiled/is-animated"));
const _detectcontenttype = require("./detect-content-type");
const _imagetype = require("./image-type");
const _extractetag = require("./extract-etag");
const _getmaxage = require("./get-max-age");
const _imageerror = require("./image-error");
const _validatepngchunks = require("./validate-png-chunks");
const _sharp = require("./sharp");
const _nsio = require("./nsio");
const _imageoptimizerconstants = require("../../shared/lib/image-optimizer-constants");
function _interop_require_default(obj) {
    return obj && obj.__esModule ? obj : {
        default: obj
    };
}
const ANIMATABLE_TYPES = [
    _imagetype.WEBP,
    _imagetype.PNG,
    _imagetype.GIF
];
const BYPASS_TYPES = [
    _imagetype.SVG,
    _imagetype.ICO,
    _imagetype.ICNS,
    _imagetype.BMP,
    _imagetype.JXL,
    _imagetype.HEIC,
    _imagetype.TIFF
];
// sharp's `limitInputPixels` caps total area (width x height) but doesn't
// account for long, narrow PNG images. While libpng does have a cap per axis
// of 1 million pixels, that's significantly larger than other image formats.
// So we reduced this per-axis cap to 2^16 pixels to make PNG match JPEG cap
// and ensure greater protection against excessively large images in memory.
// https://github.com/pnggroup/libpng/blob/v1.6.58/libpng-manual.txt#L660
// https://www.w3.org/Graphics/JPEG/itu-t81.pdf#page=40
const MAX_PNG_DIMENSION = 65535;
async function imageOptimizerTransform(imageUpstream, paramsResult, opts = {}) {
    const { href, quality, width, mimeType } = paramsResult;
    const { buffer: upstreamBuffer, etag: upstreamEtag } = imageUpstream;
    const { dangerouslyAllowSVG = false, minimumCacheTTL = 0 } = opts;
    // `??` instead of a destructuring default, so that `null` is also replaced
    const timeoutInSeconds = opts.timeoutInSeconds ?? _imageoptimizerconstants.DEFAULT_IMG_OPT_TIMEOUT_IN_SECONDS;
    const maxAge = Math.max(minimumCacheTTL, (0, _getmaxage.getMaxAge)(imageUpstream.cacheControl));
    const upstreamType = await (0, _detectcontenttype.detectContentType)(upstreamBuffer);
    if (!upstreamType || !upstreamType.startsWith('image/') || upstreamType.includes(',')) {
        var _opts_logger;
        (_opts_logger = opts.logger) == null ? void 0 : _opts_logger.error("The requested resource isn't a valid image for", href, 'received', upstreamType);
        throw new _imageerror.ImageError(400, "The requested resource isn't a valid image.");
    }
    if (upstreamType.startsWith('image/svg') && !dangerouslyAllowSVG) {
        var _opts_logger1;
        (_opts_logger1 = opts.logger) == null ? void 0 : _opts_logger1.error(`The requested resource "${href}" has type "${upstreamType}" but dangerouslyAllowSVG is disabled. Consider adding the "unoptimized" property to the <Image>.`);
        throw new _imageerror.ImageError(400, '"url" parameter is valid but image type is not allowed');
    }
    if (upstreamType === _imagetype.PNG) {
        (0, _validatepngchunks.validatePngChunks)(upstreamBuffer);
    }
    if (ANIMATABLE_TYPES.includes(upstreamType) && (0, _isanimated.default)(upstreamBuffer)) {
        var _opts_logger2;
        (_opts_logger2 = opts.logger) == null ? void 0 : _opts_logger2.warnOnce(`The requested resource "${href}" is an animated image so it will not be optimized. Consider adding the "unoptimized" property to the <Image>.`);
        return {
            buffer: upstreamBuffer,
            contentType: upstreamType,
            maxAge,
            etag: upstreamEtag,
            upstreamEtag,
            optimized: false
        };
    }
    if (BYPASS_TYPES.includes(upstreamType)) {
        return {
            buffer: upstreamBuffer,
            contentType: upstreamType,
            maxAge,
            etag: upstreamEtag,
            upstreamEtag,
            optimized: false
        };
    }
    let contentType;
    if (mimeType) {
        contentType = mimeType;
    } else if (upstreamType === _imagetype.WEBP || upstreamType === _imagetype.AVIF) {
        // Downlevel WebP and AVIF when the client does not advertise support.
        contentType = _imagetype.JPEG;
    } else {
        contentType = upstreamType;
    }
    try {
        if (upstreamType === _imagetype.PNG && !opts.safeImageOptimization) {
            if (upstreamBuffer.length < 33 || upstreamBuffer.readUInt32BE(8) !== 13 || upstreamBuffer.toString('latin1', 12, 16) !== 'IHDR') {
                throw new _imageerror.ImageError(400, 'Invalid PNG header: missing IHDR chunk');
            }
            const pngWidth = upstreamBuffer.readUInt32BE(16);
            if (pngWidth > MAX_PNG_DIMENSION) {
                throw new _imageerror.ImageError(400, `Invalid PNG width: ${pngWidth} pixels`);
            }
            const pngHeight = upstreamBuffer.readUInt32BE(20);
            if (pngHeight > MAX_PNG_DIMENSION) {
                throw new _imageerror.ImageError(400, `Invalid PNG height: ${pngHeight} pixels`);
            }
        }
        const optimizeOpts = {
            ...opts,
            buffer: upstreamBuffer,
            contentType,
            quality,
            width,
            timeoutInSeconds
        };
        const optimizedBuffer = opts.safeImageOptimization ? await (0, _nsio.nsioOptimizeImage)(optimizeOpts) : await (0, _sharp.optimizeImage)(optimizeOpts);
        return {
            buffer: optimizedBuffer,
            contentType,
            maxAge,
            etag: (0, _extractetag.getImageEtag)(optimizedBuffer),
            upstreamEtag,
            optimized: true
        };
    } catch (error) {
        // If we fail to optimize, fallback to the original image
        return {
            buffer: upstreamBuffer,
            contentType: upstreamType,
            maxAge: minimumCacheTTL,
            etag: upstreamEtag,
            upstreamEtag,
            optimized: false,
            error
        };
    }
}

//# sourceMappingURL=transform.js.map