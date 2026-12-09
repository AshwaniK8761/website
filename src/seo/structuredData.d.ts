export function organizationLd(site: string, name: string): Record<string, unknown>;
export function breadcrumbLd(site: string, crumbs: Array<{ name: string; path: string }>): Record<string, unknown>;
export function articleLd(site: string, siteName: string, a: Record<string, any>): Array<Record<string, unknown>>;
