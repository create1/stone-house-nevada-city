/**
 * Wedding package builder catalog.
 * Venue, bar, fees, photos, and inclusions follow the wedding pricing pamphlet.
 * Sides, passed appetizers, dessert, florals, and vendor services are not priced in the
 * pamphlet. Those keep the package builder's own prices.
 */

/** Comes with every protein, on top of the entrée. */
const DINNER_INCLUDES = [
  "3 hors d’oeuvres",
  "Salad",
  "2 sides",
  "Table setting",
  "Cloth napkins",
  "Coffee, tea, lemonade",
];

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
    maximumGuests: 300,
    // Family style, buffet, and plated. A cocktail party is standing, so it is not limited by this.
    seatedMaximumGuests: 150,
    // Whole hours on a 24-hour clock; 24 is midnight.
    hours: { included: 12, extraRate: 1000, start: 11, end: 23, starts: [10, 11, 12, 13, 14], ends: [20, 21, 22, 23, 24] },
    depositRate: 0.5,
  },
  catering: {
    foodMinimum: 3000,
    lead:
      "Choose one or two proteins. With two, the price per guest is the average of both. Prices are before tax and the 22% service fee. Food catering has a $3,000 minimum.",
    includesNote:
      "Family style, buffet, and plated include china, stemware, silverware, and cloth napkins. Those are included only with Stone House catering. Tablecloths are not included.",
    proteins: [
      {
        id: "vegetarian",
        name: "Vegi",
        pricePerPerson: 59,
        priceLabel: "$59",
        description: "Seasonal vegetarian entrée.",
        includes: ["Vegetarian entrée", ...DINNER_INCLUDES],
        image: "/assets/images/per-protein/vegan.jpg",
        examples: [
          { name: "Thai green curry", text: "With eggplant, cauliflower, and basmati" },
          { name: "Handmade agnolotti", text: "" },
          { name: "Potato gnocchi", text: "" },
        ],
      },
      {
        id: "chicken",
        name: "Chicken",
        pricePerPerson: 69,
        priceLabel: "$69",
        description: "Chicken entrée.",
        includes: ["Chicken entrée", "Vegetarian option", ...DINNER_INCLUDES],
        image: "/assets/images/per-protein/chicken.jpg",
        examples: [
          { name: "Za’atar chicken", text: "With roasted garlic jus" },
          { name: "Roasted chicken", text: "With lemon thyme garlic jus, farro, butternut squash, and wild mushrooms" },
        ],
      },
      {
        id: "fish",
        name: "Fish",
        pricePerPerson: 79,
        priceLabel: "$79",
        description: "Fish entrée.",
        includes: ["Fish entrée", "Vegetarian option", ...DINNER_INCLUDES],
        image: "/assets/images/per-protein/fish.jpg",
        examples: [
          { name: "Roasted salmon", text: "With lemon chive butter" },
          { name: "Seared seabass", text: "With roasted cauliflower, tomato, olive, and garlic" },
        ],
      },
      {
        id: "steak",
        name: "Steak",
        pricePerPerson: 89,
        priceLabel: "$89",
        description: "Steak entrée.",
        includes: ["Steak entrée", "Vegetarian option", ...DINNER_INCLUDES],
        image: "/assets/images/per-protein/steak.jpg",
        examples: [
          { name: "Flat iron steak", text: "With grilled peppers and chimichurri" },
          { name: "Beef short ribs", text: "With gremolata" },
          { name: "Filet of beef", text: "With potato Gruyère gratin and red wine sauce" },
        ],
      },
    ],
    styles: [
      {
        id: "familyStyle",
        name: "Family style",
        upcharge: 0,
        priceLabel: "Included",
        description: "Three passed hors d’oeuvres, one first course, two entrées, a seasonal vegetarian entrée, and two sides.",
        dishes: ["Za’atar chicken with roasted garlic jus", "Beef short ribs with gremolata"],
      },
      {
        id: "buffet",
        name: "Buffet",
        upcharge: 0,
        priceLabel: "Included",
        description: "Three passed hors d’oeuvres, one first course, two entrées, a seasonal vegetarian entrée, and two sides.",
        dishes: ["Flat iron steak with grilled peppers and chimichurri", "Roasted salmon with lemon chive butter"],
      },
      {
        // The pamphlet's plated range is $10 above family style and buffet ($79–$99 against $69–$89).
        id: "plated",
        name: "Plated",
        upcharge: 10,
        priceLabel: "+$10 per guest",
        usesHighestProtein: true,
        description: "Three passed hors d’oeuvres, one first course, two entrées, and a seasonal vegetarian entrée. Each entrée is served with its accompaniments in place of the two sides. With two proteins, the higher price applies to every guest.",
        dishes: ["Filet of beef, potato Gruyère gratin, and red wine sauce", "Seared seabass with roasted cauliflower, tomato, olive, and garlic"],
      },
    ],
    sides: {
      name: "Additional side dishes",
      maximum: 5,
      pricePerPerson: 6,
      unitLabel: "per guest, per side",
      examples: ["Garlic Mashed Potatoes", "Truffle Mac & Cheese", "Roasted Vegetables", "Rice Pilaf", "Grilled Asparagus"],
    },
    appetizers: {
      name: "Additional passed appetizers",
      maximum: 6,
      pricePerPerson: 5,
      unitLabel: "per guest, per appetizer",
      examples: ["Bruschetta", "Shrimp Cocktail", "Caprese Skewers", "Mini Sliders", "Stuffed Mushrooms", "Spring Rolls"],
    },
    dessert: {
      name: "Dessert course",
      pricePerPerson: 10,
      unitLabel: "per guest",
      description: "Cake cutting service, plated dessert, or dessert bar. Final selection is confirmed during planning.",
    },
    cocktail: {
      id: "cocktail",
      name: "Cocktail party",
      priceFrom: 39,
      priceTo: 69,
      priceLabel: "$39–$69",
      description: "The reception. Passed hors d’oeuvres. Three are $39 per guest for each hour. Five are $49. A few from the menu: saffron arancini with black garlic aioli; bacon-wrapped dates stuffed with blue cheese; za’atar chicken and red pepper skewers with tzatziki; tuna tartare with avocado cream and a crispy wonton.",
      options: [
        { id: "three", name: "Three passed hors d’oeuvres", pricePerPerson: 39, priceLabel: "$39 per guest for each hour" },
        { id: "five", name: "Five passed hors d’oeuvres", pricePerPerson: 49, priceLabel: "$49 per guest" },
      ],
      image: "/assets/catering/stone-house-family-style-mediterranean-catering-table.jpg",
    },
    grazing: { name: "Grazing station", pricePerPerson: 25, description: "Book it on its own, or add it to your passed appetizers." },
    outsideCatering: {
      id: "outside",
      name: "Outside Catering",
      price: 1000,
      priceLabel: "$1,000 flat",
      description: "Weekday option. $1,000 outside catering fee. No use of our kitchen, plates, flatware, or napkins.",
    },
  },
  beverages: {
    barMinimum: 800,
    lead: "Four hours of open bar, or four hours of beer and wine service. Prices are before tax and the 22% service fee. Bar service has an $800 minimum.",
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
  florals: {
    lead: "Floral packages through our preferred vendor. Custom requests are available. Florals are tax-exempt.",
    packages: [
      { id: "intimate", name: "Intimate", price: 1500, includes: ["Bridal bouquet", "4 bridesmaid bouquets", "5 boutonnieres", "Centerpieces for 10 tables"] },
      { id: "classic", name: "Classic", price: 2500, includes: ["Everything in Intimate", "Ceremony arch flowers", "Cocktail arrangements", "Centerpieces for 15 tables"] },
      { id: "elegant", name: "Elegant", price: 5000, includes: ["Everything in Classic", "Premium flower varieties", "Large ceremony installations", "Centerpieces for 25 tables"] },
      { id: "luxury", name: "Luxury", price: 10000, includes: ["Everything in Elegant", "Premium imported flowers", "Room transformations", "Ceiling installations"] },
    ],
  },
  services: {
    lead: "Preferred vendors. You may bring your own. These services are tax-exempt.",
    items: [
      { id: "photography", name: "Professional photography", price: 4500, includes: ["8 hours of coverage", "2 photographers", "500+ edited images"] },
      { id: "weddingPlanner", name: "Event planning", price: 2500, includes: ["Event planning", "Timeline creation", "Vendor management"] },
      { id: "dj", name: "DJ entertainment", price: 2500, includes: ["5 hours of service", "Professional sound system", "Dance floor lighting"] },
    ],
  },
  fees: {
    serviceFeeRate: 0.22,
    serviceFeeLabel: "Service Fee — 22%",
    serviceFeeNote: "Applied to food and beverage before tax. The fee covers staffing and operations. It is not a tip.",
    salesTaxRate: 0.08875,
    venueTaxableShare: 0.5,
    salesTaxLabel: "Sales Tax — 8.875%",
    salesTaxNote: "Nevada County sales tax. Applied to food, beverage, and the service fee, and to half the venue rental when food or beverage is served.",
  },
};

/** Short Monday-through-Thursday packages. Friday, Saturday, and Sunday stay on the full wedding rental. */
export const SMALL_PACKAGES = [
  {
    id: "just-us",
    name: "Just Us",
    guests: 2,
    minGuests: 2,
    hours: 1,
    maxHours: 1,
    windowDays: 60,
    food: 0,
    bar: 0,
    price: 1800,
    summary: "2 guests · 1 hour · ceremony and champagne toast",
  },
  {
    id: "micro-wedding",
    name: "Micro Wedding",
    guests: 30,
    minGuests: 2,
    hours: 5,
    maxHours: 13,
    windowDays: null,
    food: 3000,
    bar: 0,
    choosesBar: true,
    price: 5000,
    summary: "Up to 30 guests · 5 to 13 hours · $1,000 an hour · dinner and cocktail hour · bar chosen next",
  },
  {
    // Venue only, by the hour. Catering and bar are chosen and priced as they are for a full wedding.
    id: "hourly",
    name: "Hourly Rental",
    hourly: true,
    guests: 300,
    minGuests: 31,
    defaultGuests: 50,
    hours: 5,
    maxHours: 13,
    windowDays: null,
    food: 0,
    bar: 0,
    price: 5000,
    summary: "Over 30 guests · 5 to 13 hours · $1,000 an hour · add catering and bar",
  },
];

function weekdayOf(iso) {
  const [year, month, day] = String(iso).split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function daysUntil(iso, today) {
  return Math.round((Date.parse(`${iso}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86400000);
}

export function smallPackagePrice(pkg) {
  return pkg.price;
}

export function smallPackageTotal(pkg) {
  return pkg.price + pkg.food + pkg.bar;
}

/** The guest count and hours a cart asks of a package. Blank values mean the package's own quantities. */
export function packageQuantities(cart, pkg) {
  const guests = Number(cart?.guestCount) || pkg.defaultGuests || pkg.guests;
  const hours = (Number(cart?.venue?.end) - Number(cart?.venue?.start)) || pkg.hours;
  return { guests, hours };
}

/** Adds the bar line, topped up to the bar minimum, and returns what the bar costs. */
function addBar(add, bar, guests) {
  if (!bar) return 0;
  const { barMinimum } = PRICING_PAGE.beverages;
  const total = add("Beverage", bar.name, guests, bar.pricePerPerson, true);
  if (total >= barMinimum) return total;
  return total + add("Beverage", "Bar minimum adjustment", 1, roundMoney(barMinimum - total), true);
}

const clamp = (value, min, max) => Math.min(max, Math.max(min, Math.round(value)));

/** Packages start at 4 PM, and earlier when a longer one would otherwise run past midnight. */
export const packageStart = (hours) => Math.min(16, 24 - hours);

/** Packages offered on this date. Just Us is only inside its booking window. */
export function smallPackagesFor(iso, today) {
  const weekday = weekdayOf(iso);
  if (weekday === 0 || weekday === 5 || weekday === 6) return [];
  return SMALL_PACKAGES.filter((pkg) => pkg.windowDays == null || daysUntil(iso, today) <= pkg.windowDays);
}

export function smallPackageProblem(cart, today) {
  const id = cart?.package;
  if (!id) return "";
  const pkg = SMALL_PACKAGES.find((item) => item.id === id);
  const date = String(cart?.venue?.date || "").slice(0, 10);
  if (!pkg) return "Choose a package that is offered.";
  if (!smallPackagesFor(date, today).some((item) => item.id === id)) {
    return pkg.windowDays
      ? `${pkg.name} is offered Monday through Thursday, within ${pkg.windowDays} days.`
      : `${pkg.name} is offered Monday through Thursday.`;
  }
  const { guests, hours } = packageQuantities(cart, pkg);
  if (!Number.isInteger(guests) || guests < pkg.minGuests || guests > pkg.guests) {
    return `${pkg.name} is for ${pkg.minGuests === pkg.guests ? pkg.guests : `${pkg.minGuests} to ${pkg.guests}`} guests.`;
  }
  if (!Number.isInteger(hours) || hours < pkg.hours || hours > pkg.maxHours) {
    return `${pkg.name} is ${pkg.hours === pkg.maxHours ? pkg.hours : `${pkg.hours} to ${pkg.maxHours}`} ${pkg.maxHours === 1 ? "hour" : "hours"}.`;
  }
  const start = Number(cart?.venue?.start) || packageStart(hours);
  if (start < PRICING_PAGE.venue.hours.starts[0] || start + hours > 24) {
    return `${pkg.name} runs between ${hourLabel(PRICING_PAGE.venue.hours.starts[0])} and ${hourLabel(24)}.`;
  }
  if (pkg.choosesBar && !PRICING_PAGE.beverages.packages.some((item) => item.id === cart?.beverages?.package)) {
    return `Choose a beverage package for ${pkg.name}.`;
  }
  return "";
}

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

function chosen(options, picked) {
  const wanted = new Set(Array.isArray(picked) ? picked : []);
  return options.filter((option) => wanted.has(option));
}

function cateringProteins(catering) {
  const wanted = Array.isArray(catering?.proteins) ? catering.proteins : [catering?.protein];
  return PRICING_PAGE.catering.proteins.filter((item) => wanted.includes(item.id)).slice(0, 2);
}

export function hourLabel(hour) {
  const clock = hour % 12 || 12;
  return `${clock}:00 ${hour % 24 < 12 ? "AM" : "PM"}`;
}

/** How many of an add-on a cart asks for. Proposals saved before counts listed the dishes by name. */
export function addOnCount(value, maximum) {
  const count = Array.isArray(value) ? value.length : Math.floor(Number(value) || 0);
  return Math.min(Math.max(count, 0), maximum);
}

/** The chosen start and end, falling back to 11 AM to 11 PM, and the hours billed beyond 12. */
export function rentalHours(venueCart) {
  const { hours } = PRICING_PAGE.venue;
  const start = hours.starts.includes(Number(venueCart?.start)) ? Number(venueCart.start) : hours.start;
  const end = hours.ends.includes(Number(venueCart?.end)) ? Number(venueCart.end) : hours.end;
  return { start, end, extra: Math.max(0, end - start - hours.included), label: `${hourLabel(start)} – ${hourLabel(end)}` };
}

/** How a booking can change after it is signed. This restates Sections 3, 3A, 3B, and 17 of the contract. */
export const CHANGE_RULES = [
  ["Add guests", "You can raise your guest count until 14 days before your event. Your total goes up to match."],
  ["Lower your guest count", "Tell us at least 14 days before your event and we lower the catering total to match. After that, you pay for the count on file. On Saturdays the count cannot go below 80. Food catering has a $3,000 minimum and bar service has an $800 minimum."],
  ["Change your menu", "You can change your menu choices until 30 days before your event. Later changes may cost extra."],
  ["Add catering or bar later", "Choose your package at least 3 months before your event. If you book closer than that, choose it within the first third of the time between signing and your event."],
];

/**
 * Prices a cart. `lines` is the itemized list behind the running total, the quote email,
 * and the contract. Food and drink carry the service fee and sales tax. When food or drink is
 * served, sales tax also applies to half the venue rental, with no service fee. Penthouse,
 * the outside catering fee, florals, and vendor services are not taxed.
 */
export function buildEstimate(cart) {
  const date = cart?.venue?.date;
  if (!date) return null;
  const packaged = SMALL_PACKAGES.find((item) => item.id === cart?.package);
  const weekdayPackage = packaged && weekdayOf(date) >= 1 && weekdayOf(date) <= 4 ? packaged : null;
  if (weekdayPackage && !weekdayPackage.hourly) return packageEstimate(cart, weekdayPackage, date);
  const hourly = weekdayPackage;
  const { venue, catering, beverages, florals, services, fees } = PRICING_PAGE;
  const guestCount = Number(cart.guestCount) || 0;
  const lines = [];
  const add = (section, name, quantity, unitPrice, foodAndBeverage = false) => {
    const line = { section, name, quantity, unitPrice, total: roundMoney(quantity * unitPrice), foodAndBeverage };
    lines.push(line);
    return line.total;
  };

  let venueCost;
  let hours;
  if (hourly) {
    const length = clamp(packageQuantities(cart, hourly).hours, hourly.hours, hourly.maxHours);
    const start = Number(cart.venue.start) || packageStart(length);
    hours = { start, end: start + length, extra: 0, label: `${hourLabel(start)} – ${hourLabel(start + length)}` };
    venueCost = add("Venue", hourly.name, length, venue.hours.extraRate);
    lines.at(-1).unit = "hour";
  } else {
    venueCost = add("Venue", venue.name, 1, venueRateForISO(date));
    hours = rentalHours(cart.venue);
    if (hours.extra) {
      add("Venue", "Additional hours", hours.extra, venue.hours.extraRate);
      lines.at(-1).unit = "hour";
    }
  }

  const outside = cart?.catering?.menu === "outside";
  const cocktail = !outside && cart?.catering?.menu === "cocktail";
  // A reception is passed appetizers, a grazing station, or both.
  const grazing = cocktail && cart.catering.grazing === true;
  const cocktailOption = grazing && cart.catering.cocktailOption === "none"
    ? null
    : catering.cocktail.options.find((item) => item.id === cart?.catering?.cocktailOption) || catering.cocktail.options[0];
  const proteins = outside || cocktail ? [] : cateringProteins(cart?.catering);
  const style = catering.styles.find((item) => item.id === cart?.catering?.style) || catering.styles[0];
  let cateringName = null;
  let pricePerGuest = null;
  let cateringTotal = 0;
  if (outside) {
    cateringName = catering.outsideCatering.name;
    cateringTotal = add("Catering", cateringName, 1, catering.outsideCatering.price);
  } else if (cocktail) {
    const parts = [
      cocktailOption && { name: `${catering.cocktail.name} · ${cocktailOption.name}`, price: cocktailOption.pricePerPerson },
      grazing && { name: catering.grazing.name, price: catering.grazing.pricePerPerson },
    ].filter(Boolean);
    cateringName = parts.map((part) => part.name).join(" + ");
    pricePerGuest = parts.reduce((sum, part) => sum + part.price, 0);
    for (const part of parts) cateringTotal += add("Catering", part.name, guestCount, part.price, true);
  } else if (proteins.length) {
    const prices = proteins.map((item) => item.pricePerPerson);
    const base = style.usesHighestProtein
      ? Math.max(...prices)
      : prices.reduce((sum, price) => sum + price, 0) / prices.length;
    cateringName = `${proteins.map((item) => item.name).join(" and ")} · ${style.name}`;
    pricePerGuest = base + style.upcharge;
    cateringTotal = add("Catering", cateringName, guestCount, pricePerGuest, true);
    for (const addOn of [catering.sides, catering.appetizers]) {
      const count = addOnCount(addOn === catering.sides ? cart.catering.sides : cart.catering.appetizers, addOn.maximum);
      if (count) cateringTotal += add("Catering", `${addOn.name} (${count})`, guestCount, addOn.pricePerPerson * count, true);
    }
    if (cart.catering.grazing === true) {
      cateringTotal += add("Catering", catering.grazing.name, guestCount, catering.grazing.pricePerPerson, true);
    }
    if (cart.catering.dessert === true) {
      cateringTotal += add("Catering", catering.dessert.name, guestCount, catering.dessert.pricePerPerson, true);
    }
  }
  // Outside caterers pay their own flat fee, and drinks do not count toward the food minimum.
  if (!outside && (cocktail || proteins.length) && cateringTotal < catering.foodMinimum) {
    cateringTotal += add("Catering", "Food minimum adjustment", 1, roundMoney(catering.foodMinimum - cateringTotal), true);
  }

  const bar = beverages.packages.find((item) => item.id === cart?.beverages?.package) || null;
  const beverageTotal = addBar(add, bar, guestCount);

  const penthouse = cart?.addOns?.penthouse ? add("Add-ons", venue.penthouse.name, 1, venue.penthouse.price) : 0;
  const floral = florals.packages.find((item) => item.id === cart?.addOns?.floral);
  if (floral) add("Add-ons", `Florals: ${floral.name}`, 1, floral.price);
  for (const service of services.items) {
    if (cart?.addOns?.[service.id] === true) add("Add-ons", service.name, 1, service.price);
  }

  const sum = (list) => roundMoney(list.reduce((total, line) => total + line.total, 0));
  const foodAndBeverage = sum(lines.filter((line) => line.foodAndBeverage));
  const serviceFee = roundMoney(foodAndBeverage * fees.serviceFeeRate);
  const served = outside || cocktail || proteins.length > 0 || Boolean(bar);
  const taxableVenue = served ? roundMoney(sum(lines.filter((line) => line.section === "Venue")) * fees.venueTaxableShare) : 0;
  // Rounded in cents, the same way the contract adds it up.
  const salesTax = Math.round(Math.round((foodAndBeverage + serviceFee + taxableVenue) * 100) * (fees.salesTaxRate * 100) / 100) / 100;
  return {
    guestCount,
    maximumGuests: proteins.length ? venue.seatedMaximumGuests : venue.maximumGuests,
    lines,
    venue: { cost: venueCost, name: hourly?.name || venue.name },
    hourly: Boolean(hourly),
    hours,
    penthouse,
    catering: {
      menu: outside ? "outside" : cocktail ? "cocktail" : proteins.length ? "proteins" : null,
      proteins: proteins.map((item) => item.id),
      style: proteins.length ? style.id : null,
      name: cateringName,
      priceFrom: pricePerGuest,
      total: roundMoney(cateringTotal),
    },
    beverages: { package: bar?.id || null, name: bar?.name || null, total: beverageTotal },
    serviceFee,
    salesTax,
    taxableVenue,
    deposit: roundMoney((sum(lines) + serviceFee) * venue.depositRate),
    totals: { grandTotal: roundMoney(sum(lines) + serviceFee + salesTax) },
    package: null,
  };
}

function packageEstimate(cart, pkg, date) {
  const { fees, venue } = PRICING_PAGE;
  const lines = [];
  const add = (section, name, quantity, unitPrice, foodAndBeverage = false) => {
    const line = { section, name, quantity, unitPrice, total: roundMoney(quantity * unitPrice), foodAndBeverage };
    lines.push(line);
    return line.total;
  };
  const asked = packageQuantities(cart, pkg);
  const guests = clamp(asked.guests, pkg.minGuests, pkg.guests);
  const hours = clamp(asked.hours, pkg.hours, pkg.maxHours);
  let venueCost = add("Venue", `${pkg.name} · ${pkg.hours} ${pkg.hours === 1 ? "hour" : "hours"}`, 1, smallPackagePrice(pkg));
  if (hours > pkg.hours) {
    venueCost += add("Venue", "Additional hours", hours - pkg.hours, venue.hours.extraRate);
    lines.at(-1).unit = "hour";
  }
  if (pkg.food) add("Catering", `Dinner for up to ${pkg.guests} guests`, 1, pkg.food, true);
  const bar = pkg.choosesBar
    ? PRICING_PAGE.beverages.packages.find((item) => item.id === cart?.beverages?.package) || null
    : null;
  const beverageTotal = addBar(add, bar, guests);
  const start = Number(cart?.venue?.start) || packageStart(hours);
  const end = start + hours;
  const sum = (list) => roundMoney(list.reduce((total, line) => total + line.total, 0));
  const foodAndBeverage = sum(lines.filter((line) => line.foodAndBeverage));
  const serviceFee = roundMoney(foodAndBeverage * fees.serviceFeeRate);
  const served = pkg.food > 0 || beverageTotal > 0 || pkg.id === "just-us";
  const taxableVenue = served ? roundMoney(venueCost * fees.venueTaxableShare) : 0;
  const salesTax = Math.round(Math.round((foodAndBeverage + serviceFee + taxableVenue) * 100) * (fees.salesTaxRate * 100) / 100) / 100;
  return {
    guestCount: guests,
    maximumGuests: pkg.guests,
    lines,
    venue: { cost: venueCost, name: pkg.name },
    hours: { start, end, extra: hours - pkg.hours, label: `${hourLabel(start)} – ${hourLabel(end)}` },
    penthouse: 0,
    catering: { menu: pkg.food ? "package" : null, proteins: [], style: null, name: pkg.food ? "Dinner" : null, priceFrom: null, total: pkg.food },
    beverages: { package: bar?.id || null, name: bar?.name || null, total: beverageTotal },
    serviceFee,
    salesTax,
    taxableVenue,
    deposit: roundMoney((sum(lines) + serviceFee) * venue.depositRate),
    totals: { grandTotal: roundMoney(sum(lines) + serviceFee + salesTax) },
    package: { id: pkg.id, name: pkg.name, guests, hours },
  };
}
