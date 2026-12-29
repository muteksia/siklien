export interface ModuleFile {
  path: string;
  content: string;
}

export interface BundleRule {
  url: string[];
  inject: string[];
}

export default interface ModuleBundle {
  files: ModuleFile[];
  rules: BundleRule[];
}