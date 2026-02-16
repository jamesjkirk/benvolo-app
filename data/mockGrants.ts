import type { Grant } from '../types';

export const mockGrants: Grant[] = [
  {
    id: 'g1',
    title: 'Future of Tech Innovation Grant',
    funder: 'Innovate Foundation',
    description: 'Funding for early-stage startups working on disruptive technologies in AI, blockchain, and IoT.',
    amount: 100000,
    deadline: '2026-12-31',
    category: 'Technology',
    eligibility: 'Must be a registered C-Corp with less than $1M in revenue.',
    source: 'Innovate Foundation Website',
    source_url: 'https://example.com/innovate-foundation/tech-grant'
  },
  {
    id: 'g2',
    title: 'Community Health Initiative',
    funder: 'Healthcare for All',
    description: 'Supports non-profits providing direct healthcare services to underserved communities.',
    amount: 50000,
    deadline: '2026-11-30',
    category: 'Healthcare',
    eligibility: 'Must be a 501(c)(3) non-profit organization.',
    source: 'Healthcare for All Portal',
    source_url: 'https://example.com/healthcare-for-all/community-initiative'
  },
  {
    id: 'g3',
    title: 'Digital Arts & Culture Fund',
    funder: 'Creative Futures Group',
    description: 'Grants for artists and organizations using digital media to create immersive art experiences.',
    amount: 25000,
    deadline: '2027-01-15',
    category: 'Arts & Culture',
    eligibility: 'Open to individual artists and non-profit arts organizations.',
    source: 'Creative Futures Website',
    source_url: 'https://example.com/creative-futures/digital-arts-fund'
  },
  {
    id: 'g4',
    title: 'Sustainable Agriculture Project',
    funder: 'Green Earth Society',
    description: 'Funding for research and implementation of sustainable farming practices.',
    amount: 75000,
    deadline: '2026-12-01',
    category: 'Environment',
    eligibility: 'Open to research institutions and agricultural businesses.',
    source: 'Grants.gov',
    source_url: 'https://grants.gov/example-id-g4'
  },
  {
    id: 'g5',
    title: 'STEM Education for Youth',
    funder: 'Innovate Foundation',
    description: 'Supports programs that provide STEM education to K-12 students in low-income areas.',
    amount: 40000,
    deadline: '2027-02-28',
    category: 'Education',
    eligibility: 'Must be a 501(c)(3) non-profit or a public school.',
    source: 'Innovate Foundation Website',
    source_url: 'https://example.com/innovate-foundation/stem-grant'
  },
  {
    id: 'g6',
    title: 'Advanced Biomedical Research Grant',
    funder: 'Healthcare for All',
    description: 'Seed funding for novel research in gene therapy and personalized medicine.',
    amount: 250000,
    deadline: '2027-03-31',
    category: 'Healthcare',
    eligibility: 'Affiliation with a recognized research institution is required.',
    source: 'Grants.gov',
    source_url: 'https://grants.gov/example-id-g6'
  },
  {
    id: 'g7',
    title: 'AI for Social Good Accelerator',
    funder: 'Global Tech Philanthropy',
    description: 'Accelerating startups building AI-powered tools that empower non-profits to operate more efficiently.',
    amount: 150000,
    deadline: '2026-09-15',
    category: 'Artificial Intelligence',
    eligibility: 'Early-stage startups with a focus on social impact.',
    source: 'Global Tech Website',
    source_url: 'https://example.com/global-tech/ai-social-good'
  },
  {
    id: 'g8',
    title: 'Open Science Infrastructure Fund',
    funder: 'Open Knowledge Alliance',
    description: 'Supporting the development of open-source tools and platforms that make scientific research more accessible and transparent.',
    amount: 75000,
    deadline: '2026-10-30',
    category: 'Science & Technology',
    eligibility: 'Open to non-profits and B-Corps building research infrastructure.',
    source: 'Open Knowledge Alliance',
    source_url: 'https://example.com/oka/infrastructure'
  },
  {
    id: 'g9',
    title: 'SBIR Phase I: AI-Driven Productivity',
    funder: 'National Science Foundation (NSF)',
    description: 'Federal funding for small businesses conducting R&D on novel AI applications that enhance productivity in the service sector.',
    amount: 275000,
    deadline: '2026-12-05',
    category: 'Government / R&D',
    eligibility: 'US-based small businesses with fewer than 500 employees.',
    source: 'Grants.gov',
    source_url: 'https://grants.gov/example-id-g9'
  },
  {
    id: 'g10',
    title: 'Civic Tech Enablement Award',
    funder: 'The Digital Society Trust',
    description: 'Awarded to technology companies creating affordable, scalable platforms that help civil society organizations navigate complex regulatory environments.',
    amount: 50000,
    deadline: '2026-08-20',
    category: 'Civic Tech',
    eligibility: 'For-profit or non-profit tech entities serving the public interest.',
    source: 'Digital Society Trust',
    source_url: 'https://example.com/dst/civic-tech'
  },
  {
    id: 'g11',
    title: 'Next-Gen SaaS Seed Fund',
    funder: 'Venture Catalyst Partners',
    description: 'Seed stage investment for high-growth SaaS platforms solving critical B2B pain points in niche markets.',
    amount: 100000,
    deadline: '2027-04-15',
    category: 'Business Development',
    eligibility: 'Pre-Series A startups with a functional MVP.',
    source: 'Venture Catalyst',
    source_url: 'https://example.com/vc/seed-fund'
  }
];