const bcrypt = require("bcryptjs");
const { connectDB, closeDB } = require("../config/db");

const DEMO_USERS = [
  {
    name: "Rafiqul Admin",
    email: "admin@fieldbook.dev",
    password: "Password123!",
    phone: "+880 1711-000001",
    role: "admin",
  },
  {
    name: "Nadia Rahman",
    email: "owner@fieldbook.dev",
    password: "Password123!",
    phone: "+880 1711-000002",
    role: "owner",
  },
  {
    name: "Tanvir Hasan",
    email: "player@fieldbook.dev",
    password: "Password123!",
    phone: "+880 1711-000003",
    role: "player",
  },
];

const DEFAULT_SLOTS = [
  "06:00-07:00",
  "07:00-08:00",
  "08:00-09:00",
  "15:00-16:00",
  "16:00-17:00",
  "17:00-18:00",
  "18:00-19:00",
  "19:00-20:00",
  "20:00-21:00",
  "21:00-22:00",
];

const SAMPLE_TURFS = [
  {
    slug: "gulshan-north-arena",
    name: "Gulshan North Arena",
    sport: "Football",
    format: "7v7 Turf",
    city: "Dhaka",
    area: "Gulshan 2",
    address: "Road 71, Gulshan 2, Dhaka 1212",
    pricePerHour: 2400,
    rating: 4.8,
    reviewCount: 42,
    surface: "FIFA-grade synthetic grass",
    lighting: "LED floodlights",
    amenities: ["Floodlights", "Changing room", "Drinking water", "Parking"],
    description:
      "Enclosed rooftop 7-a-side pitch with shock-absorbing infill, clear touchlines, and calibrated LED masts for late evening matches.",
    slots: DEFAULT_SLOTS,
  },
  {
    slug: "dhanmondi-court-house",
    name: "Dhanmondi Court House",
    sport: "Badminton",
    format: "Indoor Wooden",
    city: "Dhaka",
    area: "Dhanmondi",
    address: "Road 27 (Old), Dhanmondi, Dhaka 1209",
    pricePerHour: 900,
    rating: 4.7,
    reviewCount: 31,
    surface: "Maple hardwood court",
    lighting: "Glare-free overhead",
    amenities: ["Air-conditioned", "Locker room", "Drinking water", "Shuttle rental"],
    description:
      "Four tournament-dimension indoor badminton courts with sprung wooden flooring and side-angled glare-free lighting.",
    slots: DEFAULT_SLOTS,
  },
  {
    slug: "uttara-pavilion-turf",
    name: "Uttara Pavilion Turf",
    sport: "Cricket",
    format: "Box Cricket",
    city: "Dhaka",
    area: "Sector 11",
    address: "Road 14, Sector 11, Uttara, Dhaka 1230",
    pricePerHour: 1800,
    rating: 4.6,
    reviewCount: 27,
    surface: "Woven AstroTurf mat",
    lighting: "Full-cage LED",
    amenities: ["Netted cage", "Scoreboard", "Seating bench", "Parking"],
    description:
      "High-ceiling box cricket turf built for 6v6 and 8v8 night games with true-bounce mat strips and protective side netting.",
    slots: DEFAULT_SLOTS,
  },
  {
    slug: "banani-baseline-club",
    name: "Banani Baseline Club",
    sport: "Tennis",
    format: "Hard Court",
    city: "Dhaka",
    area: "Banani",
    address: "Road 11, Block F, Banani, Dhaka 1213",
    pricePerHour: 1600,
    rating: 4.9,
    reviewCount: 19,
    surface: "Cushioned acrylic hard court",
    lighting: "Tournament masts",
    amenities: ["Floodlights", "Racket rental", "Restroom", "Cafe corner"],
    description:
      "Quiet outdoor tennis court with high green windscreens, consistent medium-fast bounce, and shaded player benches.",
    slots: DEFAULT_SLOTS,
  },
  {
    slug: "bashundhara-ridge-pitch",
    name: "Bashundhara Ridge Pitch",
    sport: "Football",
    format: "5v5 Futsal",
    city: "Dhaka",
    area: "Bashundhara R/A",
    address: "Block I, Road 5, Bashundhara R/A, Dhaka",
    pricePerHour: 1500,
    rating: 4.5,
    reviewCount: 38,
    surface: "Low-pile futsal turf",
    lighting: "LED floodlights",
    amenities: ["Floodlights", "Bibs included", "Drinking water", "Prayer space"],
    description:
      "Fast-paced 5-a-side futsal cage ideal for university squads and weekly office leagues, complete with bibs and match balls.",
    slots: DEFAULT_SLOTS,
  },
  {
    slug: "nasirabad-bay-turf",
    name: "Nasirabad Bay Turf",
    sport: "Football",
    format: "7v7 Turf",
    city: "Chattogram",
    area: "Nasirabad",
    address: "CDA Avenue, Nasirabad, Chattogram",
    pricePerHour: 1700,
    rating: 4.7,
    reviewCount: 24,
    surface: "All-weather synthetic turf",
    lighting: "LED floodlights",
    amenities: ["Floodlights", "Covered dugout", "Parking", "First-aid kit"],
    description:
      "Drainage-ready outdoor pitch designed for Chattogram monsoon evenings, with generous run-off space around every corner.",
    slots: DEFAULT_SLOTS,
  },
  {
    slug: "khulshi-smash-arena",
    name: "Khulshi Smash Arena",
    sport: "Badminton",
    format: "Synthetic Mat",
    city: "Chattogram",
    area: "Khulshi",
    address: "Road 4, South Khulshi, Chattogram",
    pricePerHour: 800,
    rating: 4.6,
    reviewCount: 16,
    surface: "BWF-style PVC mat",
    lighting: "Side-hung LED",
    amenities: ["Indoor hall", "Changing room", "Drinking water", "Parking"],
    description:
      "Well-ventilated hall with non-slip green PVC mats and dedicated spectator gallery along the north baseline.",
    slots: DEFAULT_SLOTS,
  },
  {
    slug: "zindabazar-cricket-yard",
    name: "Zindabazar Cricket Yard",
    sport: "Cricket",
    format: "Box Cricket",
    city: "Sylhet",
    area: "Zindabazar",
    address: "Kumarpara Road, Zindabazar, Sylhet",
    pricePerHour: 1200,
    rating: 4.4,
    reviewCount: 14,
    surface: "Shock-pad artificial turf",
    lighting: "Evening floodlights",
    amenities: ["Netted cage", "Equipment locker", "Drinking water", "Seating"],
    description:
      "Compact evening cricket turf centrally located in Sylhet with full perimeter netting and quick slot turnaround.",
    slots: DEFAULT_SLOTS,
  },
];

async function seed() {
  const db = await connectDB();
  const usersCol = db.collection("users");
  const turfsCol = db.collection("turfs");
  const now = new Date();

  const userIdsByRole = {};

  for (const account of DEMO_USERS) {
    const existing = await usersCol.findOne({ email: account.email });
    if (existing) {
      userIdsByRole[account.role] = existing._id;
      console.log(`User exists: ${account.email} (${account.role})`);
    } else {
      const passwordHash = await bcrypt.hash(account.password, 10);
      const res = await usersCol.insertOne({
        name: account.name,
        email: account.email,
        passwordHash,
        phone: account.phone,
        avatarUrl: "",
        role: account.role,
        provider: "credentials",
        isBlocked: false,
        createdAt: now,
        updatedAt: now,
      });
      userIdsByRole[account.role] = res.insertedId;
      console.log(`Created user: ${account.email} (${account.role})`);
    }
  }

  const ownerId = userIdsByRole.owner;
  for (const turf of SAMPLE_TURFS) {
    const existing = await turfsCol.findOne({ slug: turf.slug });
    if (existing) {
      console.log(`Turf exists: ${turf.name}`);
    } else {
      await turfsCol.insertOne({
        ...turf,
        ownerId,
        ownerName: "Nadia Rahman",
        imageUrl: "",
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });
      console.log(`Created turf: ${turf.name}`);
    }
  }

  console.log("Seed completed.");
  await closeDB();
}

seed().catch((error) => {
  console.error("Seed failed:", error.message);
  process.exit(1);
});
