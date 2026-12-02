/** Flyer copy. Prices are cents. A size is its own orderable line. */

export const HOLIDAY_SECTIONS = [
  "Beef",
  "Premium beef",
  "Lamb",
  "Chicken",
  "Seafood",
  "Carbohydrates",
  "Sides",
  "Sweets",
  "Notes",
] as const;

export type HolidaySeedSize = { label: string; priceCents: number };

export type HolidaySeedItem = {
  section: (typeof HOLIDAY_SECTIONS)[number];
  name: string;
  description: string;
  sizes: HolidaySeedSize[];
};

const knownSections = new Set<string>(HOLIDAY_SECTIONS);

export function holidayPublicSections(itemSections: string[]) {
  const present = new Set(itemSections);
  const known = HOLIDAY_SECTIONS.filter((section) => section === "Notes" || present.has(section));
  const extra: string[] = [];
  for (const section of itemSections) {
    if (!knownSections.has(section) && !extra.includes(section)) extra.push(section);
  }
  return [...known, ...extra];
}

export function holidayEditorSections(itemSections: string[]) {
  const present = new Set(itemSections);
  const known = HOLIDAY_SECTIONS.filter((section) => present.has(section));
  const extra: string[] = [];
  for (const section of itemSections) {
    if (!knownSections.has(section) && !extra.includes(section)) extra.push(section);
  }
  return [...known, ...extra];
}

export const HOLIDAY_NOTES = [
  "Free cheddar chives biscuits on orders $50 and up.",
  "Gluten free is available for an additional $30 for the full order.",
  "Meals are prepared in a shared commercial kitchen. Cross-contamination may occur. Inform the kitchen of allergies or dietary restrictions before ordering. Nutrition values are estimates.",
];

const halfAndSquare = (halfPanCents: number, squareCents: number): HolidaySeedSize[] => [
  { label: "Half pan", priceCents: halfPanCents },
  { label: "8x8 pan", priceCents: squareCents },
];

export const HOLIDAY_CATALOG: HolidaySeedItem[] = [
  { section: "Beef", name: "Lasagna", description: "", sizes: [{ label: "Half pan", priceCents: 5500 }] },
  {
    section: "Beef",
    name: "Marinated Ribeye Steak",
    description: "Regular, Brazilian with chimichurri, Carne Asada with salsa, Thai marinated, or Gravy with mushroom and onions.",
    sizes: [{ label: "Each steak", priceCents: 3000 }],
  },
  {
    section: "Beef",
    name: "Red Wine Braised Beef (Chuck)",
    description: "",
    sizes: halfAndSquare(5500, 3000),
  },
  {
    section: "Premium beef",
    name: "Prime Rib Roast",
    description: "Au jus and horseradish.",
    sizes: [
      { label: "3 lb minimum", priceCents: 20000 },
      { label: "Additional pound", priceCents: 6000 },
    ],
  },
  {
    section: "Premium beef",
    name: "Red Wine Braised Beef (Short Rib)",
    description: "",
    sizes: [{ label: "Half pan", priceCents: 8500 }],
  },
  {
    section: "Lamb",
    name: "Lamb Chops",
    description: "Five chops minimum.",
    sizes: [
      { label: "5 chops", priceCents: 4000 },
      { label: "Additional chop", priceCents: 700 },
    ],
  },
  {
    section: "Chicken",
    name: "Full Chicken Roast with Chicken Gravy",
    description: "Glaze: Butter and Herb, Garlic Toum, Honey Garlic, or Citrus.",
    sizes: [{ label: "Each", priceCents: 2000 }],
  },
  { section: "Seafood", name: "Sushi Bake", description: "", sizes: [{ label: "Half pan", priceCents: 6000 }] },
  {
    section: "Seafood",
    name: "Baked Salmon",
    description: "Lemon and Herb, Thai-marinated, Citrus, Honey Garlic, Cheesy, or Tuscan-Style.",
    sizes: [{ label: "Full fillet", priceCents: 4000 }],
  },
  { section: "Carbohydrates", name: "Rice with herbs", description: "", sizes: halfAndSquare(2500, 1500) },
  { section: "Carbohydrates", name: "Cheesy Corn", description: "", sizes: halfAndSquare(2500, 1500) },
  { section: "Carbohydrates", name: "Mac and Cheese", description: "", sizes: halfAndSquare(4000, 3000) },
  { section: "Carbohydrates", name: "Mashed Potatoes", description: "", sizes: halfAndSquare(3000, 2000) },
  { section: "Carbohydrates", name: "Roasted Potatoes", description: "", sizes: halfAndSquare(3000, 2000) },
  {
    section: "Carbohydrates",
    name: "Tri-Colored Honey Glazed Carrots",
    description: "",
    sizes: halfAndSquare(3000, 2000),
  },
  { section: "Sides", name: "Asparagus", description: "", sizes: halfAndSquare(4000, 2500) },
  { section: "Sides", name: "Honey Glazed Brussel Sprouts", description: "", sizes: halfAndSquare(3000, 2000) },
  { section: "Sides", name: "Roasted Garlic Green Beans", description: "", sizes: halfAndSquare(3000, 2000) },
  { section: "Sides", name: "Super greens", description: "", sizes: halfAndSquare(3000, 2000) },
  { section: "Sides", name: "Collard Greens", description: "", sizes: halfAndSquare(3000, 2000) },
  { section: "Sweets", name: "Apple Pie", description: "", sizes: [{ label: "Each", priceCents: 2000 }] },
  { section: "Sweets", name: "Berry Cheesecake Pie", description: "", sizes: [{ label: "Each", priceCents: 2000 }] },
  {
    section: "Sweets",
    name: "Ube Cheesecake Pie (Sweet Purple Yam)",
    description: "",
    sizes: [{ label: "Each", priceCents: 2000 }],
  },
  { section: "Sweets", name: "Chocolate Brownie Cake", description: "", sizes: [{ label: "Each", priceCents: 3000 }] },
  {
    section: "Notes",
    name: "Gluten free for the full order",
    description: "Additional $30 for the full order.",
    sizes: [{ label: "Full order", priceCents: 3000 }],
  },
];
