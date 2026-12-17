// WARNING: This module is publicly exposed as
// `next/experimental/image-optimizer-transform` and consumed outside this repo,
// so its location and export surface are a stable contract. Please keep this
// module lightweight with very few imports since it runs in a child process.
// Please do NOT add new imports without considering their impact on its
// dependency graph.
import isAnimated from 'next/dist/compiled/is-animated';
import { detectContentType } from './detect-content-type';
import { AVIF, BMP, GIF, HEIC, ICNS, ICO, JPEG, JXL, PNG, SVG, TIFF, WEBP } from './image-type';
import { getImageEtag } from './extract-etag';
import { getMaxAge } from './get-max-age';
import { ImageError } from './image-error';
import { validatePngChunks } from './validate-png-chunks';
import { getSharp, optimizeImage } from './sharp';
import { nsioOptimizeImage } from './nsio';
import { DEFAULT_IMG_OPT_TIMEOUT_IN_SECONDS } from '../../shared/lib/image-optimizer-constants';
export { ImageError };
export { getMaxAge };
export { getSharp };
const ANIMATABLE_TYPES = [
    WEBP,
    PNG,
    GIF
];
const BYPASS_TYPES = [
    SVG,
    ICO,
    ICNS,
    BMP,
    JXL,
    HEIC,
    TIFF
];
// sharp's `limitInputPixels` caps total area (width x height) but doesn't
// account for long, narrow PNG images. While libpng does have a cap per axis
// of 1 million pixels, that's significantly larger than other image formats.
// So we reduced this per-axis cap to 2^16 pixels to make PNG match JPEG cap
// and ensure greater protection against excessively large images in memory.
// https://github.com/pnggroup/libpng/blob/v1.6.58/libpng-manual.txt#L660
// https://www.w3.org/Graphics/JPEG/itu-t81.pdf#page=40
const MAX_PNG_DIMENSION = 65535;
export async function imageOptimizerTransform(imageUpstream, paramsResult, opts = {}) {
    const { href, quality, width, mimeType } = paramsResult;
    const { buffer: upstreamBuffer, etag: upstreamEtag } = imageUpstream;
    const { dangerouslyAllowSVG = false, minimumCacheTTL = 0 } = opts;
    // `??` instead of a destructuring default, so that `null` is also replaced
    const timeoutInSeconds = opts.timeoutInSeconds ?? DEFAULT_IMG_OPT_TIMEOUT_IN_SECONDS;
    const maxAge = Math.max(minimumCacheTTL, getMaxAge(imageUpstream.cacheControl));
    const upstreamType = await detectContentType(upstreamBuffer);
    if (!upstreamType || !upstreamType.startsWith('image/') || upstreamType.includes(',')) {
        var _opts_logger;
        (_opts_logger = opts.logger) == null ? void 0 : _opts_logger.error("The requested resource isn't a valid image for", href, 'received', upstreamType);
        throw new ImageError(400, "The requested resource isn't a valid image.");
    }
    if (upstreamType.startsWith('image/svg') && !dangerouslyAllowSVG) {
        var _opts_logger1;
        (_opts_logger1 = opts.logger) == null ? void 0 : _opts_logger1.error(`The requested resource "${href}" has type "${upstreamType}" but dangerouslyAllowSVG is disabled. Consider adding the "unoptimized" property to the <Image>.`);
        throw new ImageError(400, '"url" parameter is valid but image type is not allowed');
    }
    if (upstreamType === PNG) {
        validatePngChunks(upstreamBuffer);
    }
    if (ANIMATABLE_TYPES.includes(upstreamType) && isAnimated(upstreamBuffer)) {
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
    } else if (upstreamType === WEBP || upstreamType === AVIF) {
        // Downlevel WebP and AVIF when the client does not advertise support.
        contentType = JPEG;
    } else {
        contentType = upstreamType;
    }
    try {
        if (upstreamType === PNG && !opts.safeImageOptimization) {
            if (upstreamBuffer.length < 33 || upstreamBuffer.readUInt32BE(8) !== 13 || upstreamBuffer.toString('latin1', 12, 16) !== 'IHDR') {
                throw new ImageError(400, 'Invalid PNG header: missing IHDR chunk');
            }
            const pngWidth = upstreamBuffer.readUInt32BE(16);
            if (pngWidth > MAX_PNG_DIMENSION) {
                throw new ImageError(400, `Invalid PNG width: ${pngWidth} pixels`);
            }
            const pngHeight = upstreamBuffer.readUInt32BE(20);
            if (pngHeight > MAX_PNG_DIMENSION) {
                throw new ImageError(400, `Invalid PNG height: ${pngHeight} pixels`);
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
        const optimizedBuffer = opts.safeImageOptimization ? await nsioOptimizeImage(optimizeOpts) : await optimizeImage(optimizeOpts);
        return {
            buffer: optimizedBuffer,
            contentType,
            maxAge,
            etag: getImageEtag(optimizedBuffer),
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