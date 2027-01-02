export interface ModuleFile {
  path: string;
  content: string;
}

export interface BundleIframeRule {
  url: string[];
  selector: string[];
  inject: string[];
}

export interface BundleRule {
  url: string[];
  inject: string[];
  iframe?: BundleIframeRule[];
}

export default interface ModuleBundle {
  files: ModuleFile[];
  rules: BundleRule[];
}