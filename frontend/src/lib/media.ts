/**
 * Centralized media registry for EcoLearn AI.
 *
 * To swap ANY hero banner or topic photo, simply replace the matching file in
 * `frontend/public/images/ecolearn/` OR update its path below — no component
 * edits required.
 */

export interface BannerMedia {
  src: string;
  alt: string;
  /** Optional photo location caption rendered cleanly in the bottom-right corner. */
  caption?: string;
}

export const HERO_MEDIA = {
  studentHome: {
    src: "/images/ecolearn/campus-hero.jpg",
    alt: "Sunlit university campus courtyard with students and shade trees",
  },
  wasteSorting: {
    src: "/images/ecolearn/topic-waste.jpg",
    alt: "Color-coded blue, green, and yellow recycling bins on a campus walkway",
    caption: "Campus Recycling Station",
  },
  greenChallenges: {
    src: "/images/ecolearn/challenge-tree-planting.jpg",
    alt: "University students planting an indigenous sapling together on campus",
    caption: "Campus Tree Drive • Main Quad",
  },
  wasteStaff: {
    src: "/images/ecolearn/topic-waste.jpg",
    alt: "Color-coded campus recycling bins outdoors",
    caption: "Campus Waste Operations",
  },
  facilitiesStaff: {
    src: "/images/ecolearn/topic-energy.jpg",
    alt: "Solar panels and wind turbines on a sunlit hillside",
    caption: "Energy & Utilities Monitoring",
  },
  defaultCampus: {
    src: "/images/ecolearn/campus-hero.jpg",
    alt: "Modern East African university courtyard",
  },
  authLanding: {
    src: "/images/ecolearn/campus-hero.jpg",
    alt: "Modern East African university campus courtyard",
  },
} as Record<string, BannerMedia>;
