export interface ModuleIframeRule {
  url?: string | string[];
  selector?: string | string[];
  inject: string | string[];
}

export interface ModuleRule {
  url: string | string[];
  inject?: string | string[];
  iframe?: ModuleIframeRule | ModuleIframeRule[];
}

export default interface ModuleManifest {
  format_version: number;
  version: string;
  name: string;
  files: string | string[];
  rules: ModuleRule | ModuleRule[];
}
