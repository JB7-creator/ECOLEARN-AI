import {
  Droplets,
  Flame,
  Leaf,
  PawPrint,
  Recycle,
  ShoppingBag,
  Sprout,
  Sun,
  type LucideIcon,
} from "lucide-react";

export interface TopicVisual {
  slug: string;
  title: string;
  shortTitle: string;
  description: string;
  sdgTags: string[];
  estimatedMinutes: string;
  lessonCount: number;
  image: string;
  imageAlt: string;
  accentBg: string;
  accentText: string;
  icon: LucideIcon;
  sdgColors: Record<string, string>;
}

const DEFAULT_SDG_COLORS: Record<string, string> = {
  "SDG 13": "bg-[#EAF3ED] text-[#14472A] border-[#C6DFCF]",
  "SDG 15": "bg-[#EAF5EC] text-[#1C5730] border-[#C2E2C9]",
  "SDG 7": "bg-[#FFF6E5] text-[#8B5304] border-[#F2D59B]",
  "SDG 2": "bg-[#FDF2EA] text-[#8C430E] border-[#EECBB1]",
  "SDG 6": "bg-[#E9F4FA] text-[#124B6B] border-[#BCDCEB]",
  "SDG 11": "bg-[#FFF2E8] text-[#9E3F0B] border-[#F0C29E]",
  "SDG 12": "bg-[#F4EEE9] text-[#4E3222] border-[#DCC8B9]",
};

export const SUSTAINABILITY_TOPICS: TopicVisual[] = [
  {
    slug: "climate-change",
    title: "Climate Change & Mitigation",
    shortTitle: "Climate change",
    description: "Greenhouse gases, global warming, and practical campus decarbonization.",
    sdgTags: ["SDG 13"],
    estimatedMinutes: "5–7 min",
    lessonCount: 3,
    image: "/images/ecolearn/topic-climate.jpg",
    imageAlt: "Lush green Kenyan highland valley beneath sunlit clouds",
    accentBg: "bg-[#B84E10]",
    accentText: "text-white",
    icon: Flame,
    sdgColors: DEFAULT_SDG_COLORS,
  },
  {
    slug: "biodiversity",
    title: "Biodiversity & Ecosystems",
    shortTitle: "Biodiversity",
    description: "Protecting Kenyan habitats, native flora, and campus green spaces.",
    sdgTags: ["SDG 15"],
    estimatedMinutes: "5–7 min",
    lessonCount: 3,
    image: "/images/ecolearn/topic-biodiversity.jpg",
    imageAlt: "Reticulated giraffe browsing acacia leaves in Kenya",
    accentBg: "bg-[#1B4332]",
    accentText: "text-white",
    icon: PawPrint,
    sdgColors: DEFAULT_SDG_COLORS,
  },
  {
    slug: "renewable-energy",
    title: "Renewable Energy",
    shortTitle: "Renewable energy",
    description: "Solar, geothermal, wind, and Kenya's clean electricity grid mix.",
    sdgTags: ["SDG 7"],
    estimatedMinutes: "5–7 min",
    lessonCount: 3,
    image: "/images/ecolearn/topic-energy.jpg",
    imageAlt: "Solar panel arrays and white wind turbines on a sunlit hillside",
    accentBg: "bg-[#C77D0A]",
    accentText: "text-white",
    icon: Sun,
    sdgColors: DEFAULT_SDG_COLORS,
  },
  {
    slug: "food-security",
    title: "Sustainable Food Security",
    shortTitle: "Food security",
    description: "Food waste reduction, low-carbon diets, and resilient agriculture.",
    sdgTags: ["SDG 2", "SDG 12"],
    estimatedMinutes: "5–7 min",
    lessonCount: 3,
    image: "/images/ecolearn/topic-food.jpg",
    imageAlt: "Woven basket overflowing with fresh Kenyan produce",
    accentBg: "bg-[#2C6B3F]",
    accentText: "text-white",
    icon: Sprout,
    sdgColors: DEFAULT_SDG_COLORS,
  },
  {
    slug: "water-conservation",
    title: "Water Conservation",
    shortTitle: "Water conservation",
    description: "Leak investigation, harvesting, and efficient campus water use.",
    sdgTags: ["SDG 6"],
    estimatedMinutes: "5–7 min",
    lessonCount: 3,
    image: "/images/ecolearn/topic-water.jpg",
    imageAlt: "Clear water droplet creating ripples on a calm blue pool",
    accentBg: "bg-[#1C6E8C]",
    accentText: "text-white",
    icon: Droplets,
    sdgColors: DEFAULT_SDG_COLORS,
  },
  {
    slug: "waste-management",
    title: "Waste Management & Circularity",
    shortTitle: "Waste management",
    description: "Segregation, recycling realities, e-waste handling, and recovery proof.",
    sdgTags: ["SDG 11", "SDG 12"],
    estimatedMinutes: "6–8 min",
    lessonCount: 3,
    image: "/images/ecolearn/topic-waste.jpg",
    imageAlt: "Color-coded campus recycling bins along a tree-lined walkway",
    accentBg: "bg-[#256D49]",
    accentText: "text-white",
    icon: Recycle,
    sdgColors: DEFAULT_SDG_COLORS,
  },
  {
    slug: "responsible-consumption",
    title: "Responsible Consumption",
    shortTitle: "Responsible consumption",
    description: "Lifecycle thinking, reuse habits, and mindful procurement choices.",
    sdgTags: ["SDG 12"],
    estimatedMinutes: "5–6 min",
    lessonCount: 3,
    image: "/images/ecolearn/topic-consumption.jpg",
    imageAlt: "Canvas tote bag, reusable steel bottle, and glass jar on a wooden desk",
    accentBg: "bg-[#3B2418]",
    accentText: "text-white",
    icon: ShoppingBag,
    sdgColors: DEFAULT_SDG_COLORS,
  },
];

const TOPIC_MAP = new Map(SUSTAINABILITY_TOPICS.map((t) => [t.slug, t]));

export function getTopicVisual(slug?: string | null, title?: string | null): TopicVisual {
  if (slug && TOPIC_MAP.has(slug)) {
    return TOPIC_MAP.get(slug)!;
  }
  const lower = (title ?? slug ?? "").toLowerCase();
  if (lower.includes("climate")) return TOPIC_MAP.get("climate-change")!;
  if (lower.includes("bio")) return TOPIC_MAP.get("biodiversity")!;
  if (lower.includes("energy") || lower.includes("solar")) return TOPIC_MAP.get("renewable-energy")!;
  if (lower.includes("food")) return TOPIC_MAP.get("food-security")!;
  if (lower.includes("water")) return TOPIC_MAP.get("water-conservation")!;
  if (lower.includes("waste")) return TOPIC_MAP.get("waste-management")!;
  if (lower.includes("consum")) return TOPIC_MAP.get("responsible-consumption")!;
  return {
    ...SUSTAINABILITY_TOPICS[0],
    slug: slug ?? "sustainability",
    title: title ?? "Sustainability topic",
    shortTitle: title ?? "Sustainability",
    icon: Leaf,
  };
}

export function sdgBadgeClass(tag: string): string {
  return DEFAULT_SDG_COLORS[tag.trim().toUpperCase()] ?? "bg-[#EFF3F0] text-[#344A3F] border-[#D5DDD8]";
}
