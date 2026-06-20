export type OvhCatalogItem = {
  universe: string;
  name: string;
  sku: string;
  priceEur: number;
};

export const OVH_CATALOG: OvhCatalogItem[] = [
  { universe: "bare_metal", name: "Rise-1", sku: "24ska01", priceEur: 59 },
  { universe: "bare_metal", name: "Advance-1", sku: "24adv01", priceEur: 119 },
  { universe: "bare_metal", name: "High Grade", sku: "24hgr01", priceEur: 299 },
  { universe: "public_cloud", name: "B2-7", sku: "b2-7", priceEur: 35 },
  { universe: "public_cloud", name: "C2-15", sku: "c2-15", priceEur: 75 },
  { universe: "public_cloud", name: "GPU-V100S", sku: "t1-45", priceEur: 450 },
  {
    universe: "hosted_private_cloud",
    name: "VMware Essentials",
    sku: "hpc-ess",
    priceEur: 800,
  },
  {
    universe: "hosted_private_cloud",
    name: "VMware Advanced",
    sku: "hpc-adv",
    priceEur: 1800,
  },
  {
    universe: "web_cloud_telecom",
    name: "Hosting Pro",
    sku: "hosting-pro",
    priceEur: 15,
  },
  { universe: "web_cloud_telecom", name: "Domain .fr", sku: "domain-fr", priceEur: 8 },
  {
    universe: "web_cloud_telecom",
    name: "Office 365 Pro",
    sku: "ms365-pro",
    priceEur: 12,
  },
];
