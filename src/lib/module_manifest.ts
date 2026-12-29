export interface ModuleRule {
  url: string | string[];
  inject: string | string[];
}

export default interface ModuleManifest {
  format_version: number;
  name: string;
  files: string | string[];
  rules: ModuleRule | ModuleRule[];
}
