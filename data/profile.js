/**
 * ============================================================================
 * PROFILE DATA MODULE | Mayank Yadav Founder Digital HQ
 * ============================================================================
 */
const PROFILE_DATA = {
  identity: {
    name: "Mayank Yadav",
    shortName: "MY",
    handle: "mayankyadav89",
    domain: "itsmayank.me",
    avatar: null,
    title: "Technology Founder & Product Architect",
    tagline: "Building UNDICIDE, AI Systems, Web3 Protocols & Digital Commerce",
    subtitle: "Creator of UNDICIDE (undicide.itsmayank.me) and Founder & CEO at MRIG Ecosystem (Rentro & GetNextIn) and Crypticard. Turning frontier technologies into real-world operating systems.",
    location: "Bhopal, Madhya Pradesh, India",
    status: {
      text: "Live: UNDICIDE · Building MRIG (Rentro & GetNextIn)",
      active: true,
      venture: "UNDICIDE & MRIG Ecosystem",
      subVentures: ["UNDICIDE (Digital Books & Tactile Reading)", "Rentro (Physical Asset Marketplace)", "GetNextIn (AI Career Platform)"],
      mode: "Active Founder & Builder"
    },
    web3: {
      ens: "Maayankyadav.base.eth",
      ensUrl: "https://basescan.org/name/Maayankyadav.base.eth",
      evm: "0x8b99d1ace44d52659bbe65f7f4c7f5d59afc2b7e",
      evmUrl: "https://etherscan.io/address/0x8b99d1ace44d52659bbe65f7f4c7f5d59afc2b7e",
      solana: "EjpYgeXXXnnpcwSq82qFDJneVY1U5zPW9L1kyDKbtpbX",
      solanaUrl: "https://solscan.io/account/EjpYgeXXXnnpcwSq82qFDJneVY1U5zPW9L1kyDKbtpbX",
      bitcoin: "Bc1pe5f0hrr0er7gd3zha0wknlw45x5mu4y5mzw87clqzjprg0mtfp0qh9y2dq",
      bitcoinUrl: "https://mempool.space/address/Bc1pe5f0hrr0er7gd3zha0wknlw45x5mu4y5mzw87clqzjprg0mtfp0qh9y2dq",
      devfolio: "https://devfolio.co/@Mayankyadav"
    },
    metrics: [
      { label: "Live Flagship", value: "UNDICIDE", sub: "undicide.itsmayank.me" },
      { label: "Web3 Community Built", value: "2,500+", sub: "Discord, X & Telegram" },
      { label: "Hackathon Bounties", value: "Unfold '23", sub: "Top Technical Track" },
      { label: "Engineering Spec", value: "AI & ML", sub: "B.Tech CSE UIT RGPV" }
    ]
  },
  bio: {
    lead: "Mayank Yadav is a technology founder and computer science engineer dedicated to architecting systems that unlock economic utility through emerging technology.",
    story: [
      "Operating at the convergence of Artificial Intelligence, digital publishing commerce, and Web3 architectures, Mayank designs products that bridge software infrastructure with everyday utility.",
      "He created and shipped UNDICIDE (undicide.itsmayank.me), a live digital books, poetry, literature, and academic publications marketplace with an integrated 3D page-turn reader, anti-piracy Cloudflare R2 PDF streaming, offline IndexedDB PWA reading vault, Turso full-text indexing, and Razorpay author royalty workflows.",
      "As Founder & CEO of MRIG, he also leads Rentro (physical asset marketplace, rentro.mrig.tech) and GetNextIn (AI-driven recruitment and skill verification ecosystem, getnextin.mrig.tech), alongside prior work founding Crypticard and leading India Business Development for Koii Network."
    ],
    principles: [
      {
        title: "Systems Over Gimmicks",
        desc: "Build durable, real-world utility. Technology must solve tangible friction points rather than chasing speculative hype."
      },
      {
        title: "Frontier Integration",
        desc: "Leverage the compounding synergy of Artificial Intelligence and decentralized ledgers to create transparent, trust-minimized ecosystems."
      },
      {
        title: "Execution Rigor",
        desc: "Bridge vision and reality through meticulous product architecture, customer validation, and relentless iteration."
      },
      {
        title: "Ecosystem Stewardship",
        desc: "Cultivate high-signal developer and builder communities that foster open collaboration and permissionless innovation."
      }
    ]
  },
  education: {
    degree: "Bachelor of Technology - Computer Science & Engineering",
    specialization: "Artificial Intelligence & Machine Learning",
    institution: "University Institute of Technology, RGPV (Bhopal, India)",
    period: "2021 - 2026",
    cgpa: "6.69 / 10",
    coursework: [
      "Artificial Intelligence",
      "Machine Learning",
      "Data Structures & Algorithms",
      "Database Management Systems",
      "Operating Systems",
      "Computer Networks",
      "Applied Statistics & Probability"
    ]
  },
  certifications: [
    {
      title: "IBM Certified Developer - Cognos 10 BI Data Warehouses",
      issuer: "Cognitive Class / IBM",
      date: "January 2024",
      skills: ["Data Warehousing", "Business Intelligence", "Analytics Architecture"]
    }
  ],
  writings: {
    status: "Currently Writing & Publishing",
    focus: "Explorations on decentralized systems, physical asset liquidity, AI agent workflows, and startup mental models.",
    currentDraft: "The Liquidity of Things: How Decentralized Infrastructure Powers Physical Asset Marketplaces"
  }
};

if (typeof window !== 'undefined') {
  window.HQ_DATA = window.HQ_DATA || {};
  window.HQ_DATA.profile = PROFILE_DATA;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = PROFILE_DATA;
}
