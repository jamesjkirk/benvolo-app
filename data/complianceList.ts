export interface ComplianceTerm {
  term: string;
  alternatives: string[];
  category: string;
}

export const FEDERAL_COMPLIANCE_LIST_2025: ComplianceTerm[] = [
  { term: "activism", alternatives: ["social engagement", "community participation"], category: "NSF Watchlist" },
  { term: "advocacy", alternatives: ["support efforts", "awareness raising"], category: "NSF Watchlist" },
  { term: "BIPOC", alternatives: ["specific demographics", "American individuals"], category: "NSF Watchlist" },
  { term: "equity", alternatives: ["fairness", "equal opportunity", "fair access"], category: "NSF Watchlist" },
  { term: "barrier", alternatives: ["impediment", "hindrance", "challenge"], category: "NSF Watchlist" },
  { term: "bias", alternatives: ["inclination", "preconceived notion"], category: "NSF Watchlist" },
  { term: "diversity", alternatives: ["variety", "breadth of backgrounds"], category: "NSF Watchlist" },
  { term: "discrimination", alternatives: ["unfavorable treatment", "unjust treatment"], category: "NSF Watchlist" },
  { term: "inclusion", alternatives: ["integration", "participation", "all-encompassing"], category: "NSF Watchlist" },
  { term: "institutional", alternatives: ["organizational", "foundational"], category: "NSF Watchlist" },
  { term: "marginalized", alternatives: ["underserved", "diminished"], category: "NSF Watchlist" },
  { term: "minorities", alternatives: ["smaller demographics", "specific groups"], category: "NSF Watchlist" },
  { term: "systemic", alternatives: ["foundational", "organizational structure"], category: "NSF Watchlist" },
  { term: "privilege", alternatives: ["advantage", "benefit"], category: "NSF Watchlist" },
  { term: "underserved", alternatives: ["insufficiently catered to", "high-need areas"], category: "NSF Watchlist" },
  { term: "gender", alternatives: ["sex"], category: "NSF Watchlist" },
];
