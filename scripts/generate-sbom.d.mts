export interface CycloneDxHash {
  alg: string;
  content: string;
}

export interface CycloneDxLicense {
  expression: string;
}

export interface CycloneDxProperty {
  name: string;
  value: string;
}

export interface CycloneDxComponent {
  type: "application" | "library";
  "bom-ref": string;
  group?: string;
  name: string;
  version: string;
  scope?: "required" | "optional";
  purl: string;
  hashes?: CycloneDxHash[];
  licenses?: CycloneDxLicense[];
  properties?: CycloneDxProperty[];
}

export interface CycloneDxDependency {
  ref: string;
  dependsOn: string[];
}

export interface CycloneDxBom {
  bomFormat: "CycloneDX";
  specVersion: "1.5";
  serialNumber: string;
  version: 1;
  metadata: {
    tools: {
      components: Array<{
        type: "application";
        name: string;
        version: string;
      }>;
    };
    component: CycloneDxComponent;
  };
  components: CycloneDxComponent[];
  dependencies: CycloneDxDependency[];
}

export interface SbomSanitizationFinding {
  rule: string;
  label: string;
  sample: string;
}

export interface GeneratedSbomFile {
  fileName: string;
  path: string;
  componentCount: number;
  sha256: string;
}

export interface MonorepoSbomResult {
  outDir: string;
  files: GeneratedSbomFile[];
  checksumPath: string;
}

export const DEFAULT_REPO_ROOT: string;
export const WORKSPACE_LOCKFILES: ReadonlyArray<{ id: string; lockfile: string }>;

export function generateCycloneDxFromLockfile(
  lockfileData: unknown,
  fallbackName?: string
): CycloneDxBom;

export function mergeCycloneDxBoms(
  boms: CycloneDxBom[],
  rootMeta: { name: string; version: string }
): CycloneDxBom;

export function verifySbomSanitized(
  serializedJson: string,
  label?: string
): SbomSanitizationFinding[];

export function generateMonorepoSboms(options?: {
  repoRoot?: string;
  outDir?: string;
  verify?: boolean;
}): MonorepoSbomResult;
