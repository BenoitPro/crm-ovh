export type PipelineStage = "qualification" | "proposal" | "negotiation";

export type PipelineSnapshotRow = {
  snapshot_date: string;
  opportunity_id: string;
  stage: PipelineStage;
  amount_eur: number;
  probability: number;
};

const formatDate = (date: Date): string => {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

type OpportunityConfig = {
  opportunity_id: string;
  stages: { stage: PipelineStage; amountEur: number; probability: number; days: number }[];
};

const OPPORTUNITIES: OpportunityConfig[] = [
  {
    opportunity_id: "opp-ca-001-4f5a9b2c1d3e",
    stages: [
      { stage: "qualification", amountEur: 1_200_000, probability: 20, days: 30 },
      { stage: "proposal", amountEur: 1_200_000, probability: 50, days: 35 },
      { stage: "negotiation", amountEur: 1_100_000, probability: 80, days: 25 },
    ],
  },
  {
    opportunity_id: "opp-bnp-002-7c8d9e0f1a2b",
    stages: [
      { stage: "qualification", amountEur: 2_500_000, probability: 25, days: 25 },
      { stage: "proposal", amountEur: 2_400_000, probability: 55, days: 40 },
      { stage: "negotiation", amountEur: 2_400_000, probability: 75, days: 25 },
    ],
  },
];

export const generatePipelineSnapshots = (): PipelineSnapshotRow[] => {
  const rows: PipelineSnapshotRow[] = [];
  const today = new Date();

  for (const opportunity of OPPORTUNITIES) {
    let currentDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));

    for (const stageConfig of opportunity.stages) {
      for (let dayOffset = 0; dayOffset < stageConfig.days; dayOffset += 1) {
        const snapshotDate = new Date(currentDate);
        snapshotDate.setUTCDate(snapshotDate.getUTCDate() - dayOffset);

        rows.push({
          snapshot_date: formatDate(snapshotDate),
          opportunity_id: opportunity.opportunity_id,
          stage: stageConfig.stage,
          amount_eur: stageConfig.amountEur,
          probability: stageConfig.probability,
        });
      }

      currentDate.setUTCDate(currentDate.getUTCDate() - stageConfig.days);
    }
  }

  return rows;
};

export const PIPELINE_SNAPSHOTS = generatePipelineSnapshots();
