export declare class InvalidDistDirError extends Error {
    constructor(distDir: string, appDir: string, workspaceRoot: string);
}
export declare class ReservedDistDirError extends Error {
    constructor(reservedDirName: string, errorUrl: string, distDir: string, reservedDir: string);
}
/**
 * Throws unless `distDir` is inside the application or workspace, without
 * containing the application itself or overlapping a served static root.
 */
export declare function verifyDistDir(distDir: string, appDir: string, workspaceRoot: string): void;
