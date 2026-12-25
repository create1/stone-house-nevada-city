/**
 * Wedding package builder catalog.
 * Venue, bar, fees, photos, and inclusions follow the wedding pricing pamphlet.
 * Catering prices are the per-protein rates from the pricing page.
 */

export const PRICING_PAGE = {
  source: "pricing-per-protein.html",
  venue: {
    name: "12-hour full building",
    description:
      "Exclusive full-building rental. All 7 spaces, tables and chairs, stage and wooden dance floor, screen and microphone, Meyer Sound, GrandMA lighting, and an audiovisual technician.",
    includes: "12-hour full building · All 7 spaces",
    rates: {
      monThu: 6500,
      friday: 8500,
      saturday: 10000,
      sunday: 8500,
    },
    penthouse: {
      id: "penthouse",
      name: "Penthouse overnight",
      price: 1000,
      description: "A $1,000 overnight fee for a 24-hour rental, on top of the venue price.",
      image: "/assets/stone-house-nevada-city-penthouse-kitchen-suite.jpg",
    },
    saturdayMinimumGuests: 80,
    depositRate: 0.5,
  },
  catering: {
    lead:
      "Choose a protein. Prices are per guest, before tax and the 22% service fee. Family style, buffet, and plated are the service styles on the pricing page.",
    includesNote:
      "Family style, buffet, and plated include china, stemware, and silverware. Those are included only with Stone House catering.",
    proteins: [
      {
        id: "vegetarian",
        name: "Vegi",
        pricePerPerson: 59,
        priceLabel: "$59",
        description: "Seasonal vegetarian entrée.",
        includes: ["China, stemware, and silverware", "Seasonal vegetarian entrée"],
        image: "/assets/images/per-protein/vegan.jpg",
      },
      {
        id: "chicken",
        name: "Chicken",
        pricePerPerson: 69,
        priceLabel: "$69",
        description: "Chicken entrée.",
        includes: ["China, stemware, and silverware", "Chicken entrée"],
        image: "/assets/images/per-protein/chicken.jpg",
      },
      {
        id: "fish",
        name: "Fish",
        pricePerPerson: 79,
        priceLabel: "$79",
        description: "Fish entrée.",
        includes: ["China, stemware, and silverware", "Fish entrée"],
        image: "/assets/images/per-protein/fish.jpg",
      },
      {
        id: "steak",
        name: "Steak",
        pricePerPerson: 89,
        priceLabel: "$89",
        description: "Steak entrée.",
        includes: ["China, stemware, and silverware", "Steak entrée"],
        image: "/assets/images/per-protein/steak.jpg",
      },
    ],
    styles: [
      {
        id: "familyStyle",
        name: "Family style",
        description: "Shared platters. Three passed hors d’oeuvres, one first course, two entrées, a seasonal vegetarian entrée, and two sides.",
      },
      {
        id: "buffet",
        name: "Buffet",
        description: "Self-serve stations. Three passed hors d’oeuvres, one first course, two entrées, a seasonal vegetarian entrée, and two sides.",
      },
      {
        id: "plated",
        name: "Plated",
        description: "Table service. Three passed hors d’oeuvres, one first course, two entrées, and a seasonal vegetarian entrée.",
      },
    ],
    cocktail: {
      id: "cocktail",
      name: "Cocktail party",
      priceFrom: 39,
      priceTo: 69,
      priceLabel: "$39–$69",
      description: "The reception on the pricing page. Passed hors d’oeuvres. Three are $39 per guest for each hour. Five are $49. The estimate uses the starting price.",
      image: "/assets/catering/stone-house-family-style-mediterranean-catering-table.jpg",
    },
    outsideCatering: {
      id: "outside",
      name: "Outside Catering",
      price: 1000,
      priceLabel: "$1,000 flat",
      description: "Weekday option. $1,000 outside catering fee. No kitchen use. Plates and table settings are not included. Rental options are available.",
    },
  },
  beverages: {
    lead: "Four hours of open bar, or four hours of beer and wine service. Prices are before tax and the 22% service fee.",
    packages: [
      {
        id: "beer-wine",
        name: "Beer & Wine",
        pricePerPerson: 40,
        description: "Four hours of local beers on draft and in cans, and house wines.",
        includes: ["Soft drinks, sparkling water, and juices", "Four hours of service", "No spirits"],
        image: "/assets/images/wedding-pamphlet/wine-dinner-glasses-1280w.jpg",
      },
      {
        id: "premium",
        name: "Premium Bar",
        pricePerPerson: 50,
        description: "Four hours of open bar with premium-label spirits, local beers, and curated wines.",
        includes: ["Soft drinks, sparkling water, and juices", "Four hours of service", "Premium spirits"],
        image: "/assets/images/wedding-pamphlet/bar-pour-1280w.jpg",
        badge: "Most Popular",
      },
      {
        id: "top-shelf",
        name: "Top Shelf",
        pricePerPerson: 60,
        description: "Four hours of open bar with top-shelf spirits, local beers, and fine wines.",
        includes: ["Two custom premium cocktails", "Four hours of service", "Top-shelf spirits"],
        image: "/assets/images/wedding-pamphlet/bar-flight-1280w.jpg",
      },
    ],
  },
  fees: {
    serviceFeeRate: 0.22,
    serviceFeeLabel: "Service Fee — 22%",
    serviceFeeNote: "Applied to food and beverage before tax. The fee covers staffing and operations. It is not a tip.",
    salesTaxRate: 0.08875,
    salesTaxLabel: "Sales Tax — 8.875%",
    salesTaxNote: "Nevada County sales tax. Applied to food, beverage, and the service fee. Venue rental is not taxed.",
  },
};

export function venueRateForISO(iso) {
  const [year, month, day] = String(iso).split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  if (weekday === 6) return PRICING_PAGE.venue.rates.saturday;
  if (weekday === 0) return PRICING_PAGE.venue.rates.sunday;
  if (weekday === 5) return PRICING_PAGE.venue.rates.friday;
  return PRICING_PAGE.venue.rates.monThu;
}

export function isSaturday(iso) {
  const [year, month, day] = String(iso).split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay() === 6;
}

export function formatUSD(amount) {
  return `$${Number(amount || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function roundMoney(amount) {
  return Math.round((Number(amount) || 0) * 100) / 100;
}

export function buildEstimate(cart) {
  const date = cart?.venue?.date;
  if (!date) return null;
  const guestCount = Number(cart.guestCount) || 0;
  const venueCost = venueRateForISO(date);
  const penthouse = cart?.addOns?.penthouse ? PRICING_PAGE.venue.penthouse.price : 0;
  const outside = cart?.catering?.menu === "outside" || cart?.catering?.protein === "outside";
  const cocktail = !outside && (cart?.catering?.menu === "cocktail" || cart?.catering?.style === "cocktail");
  const protein = PRICING_PAGE.catering.proteins.find((item) => item.id === cart?.catering?.protein) || null;
  const style = PRICING_PAGE.catering.styles.find((item) => item.id === cart?.catering?.style) || null;
  const cateringCost = outside
    ? PRICING_PAGE.catering.outsideCatering.price
    : cocktail
      ? PRICING_PAGE.catering.cocktail.priceFrom * guestCount
      : protein
        ? protein.pricePerPerson * guestCount
        : 0;
  const bar = PRICING_PAGE.beverages.packages.find((item) => item.id === cart?.beverages?.package) || null;
  const beverageCost = bar ? bar.pricePerPerson * guestCount : 0;
  const foodAndBeverage = (outside ? 0 : cateringCost) + beverageCost;
  const serviceFee = roundMoney(foodAndBeverage * PRICING_PAGE.fees.serviceFeeRate);
  const salesTax = roundMoney((foodAndBeverage + serviceFee) * PRICING_PAGE.fees.salesTaxRate);
  const grandTotal = roundMoney(venueCost + penthouse + cateringCost + beverageCost + serviceFee + salesTax);
  const deposit = roundMoney(venueCost * PRICING_PAGE.venue.depositRate);
  const cateringName = outside
    ? PRICING_PAGE.catering.outsideCatering.name
    : cocktail
      ? PRICING_PAGE.catering.cocktail.name
      : protein
        ? `${protein.name}${style ? ` · ${style.name}` : ""}`
        : null;
  return {
    guestCount,
    venue: { cost: venueCost, name: PRICING_PAGE.venue.name },
    penthouse,
    catering: {
      menu: outside ? "outside" : cocktail ? "cocktail" : protein?.id || null,
      protein: outside || cocktail ? null : protein?.id || null,
      style: outside || cocktail ? (cocktail ? "cocktail" : null) : style?.id || null,
      name: cateringName,
      range: cocktail ? PRICING_PAGE.catering.cocktail.priceLabel : protein?.priceLabel || null,
      priceFrom: cocktail ? PRICING_PAGE.catering.cocktail.priceFrom : protein?.pricePerPerson || null,
      total: cateringCost,
    },
    beverages: {
      package: bar?.id || null,
      name: bar?.name || null,
      total: beverageCost,
    },
    serviceFee,
    salesTax,
    deposit,
    totals: { grandTotal },
  };
}
