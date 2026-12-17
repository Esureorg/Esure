/**
 * Neutralize any EXIF IFD cycle in a JPEG/PNG/WebP/AVIF buffer before it
 * reaches sharp, preserving the image's Orientation. Mutates `buffer` in
 * place. Runs in time linear in the buffer size. Safe on non-image, truncated,
 * or malformed input: it does nothing rather than throwing. An AVIF that
 * cannot be made safe is left undecodable.
 */
export declare function sanitizeExif(buffer: Buffer): Promise<void>;
