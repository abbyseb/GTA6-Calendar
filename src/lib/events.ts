// Mission types, and the sample events shown in demo mode when nobody is signed in.

export type MissionCategory = "main" | "side" | "other";

export type IconKey = "case" | "dumb" | "ppl" | "star" | "flag" | "dots" | "clock" | "coffee" | "check";

export interface Mission {
  id: string;
  category: MissionCategory;
  /** Two-letter initials shown on the pin, used when there is no icon. */
  initials?: string;
  icon?: IconKey;
  title: string;
  summary: string;
  /** Local date, YYYY-MM-DD. */
  date: string;
  /** Local start and end time, HH:MM (24h). */
  start: string;
  end: string;
  place: string;
  address: string;
  with?: string;
  /** Who the mission is for, shown as a "+♥ Maya will appreciate this" line. */
  appreciate?: Appreciation;
  description: string;
  /** [longitude, latitude] */
  coords: [number, number];
  /** All-day events have no meaningful start and end time. */
  allDay?: boolean;
  /** Link to the event itself in Google Calendar, for real events. */
  url?: string;
  /** Name of a non-primary calendar the event came from. */
  calendar?: string;
  /** Marked completed by the user. Kept on the event itself, so it follows them across devices. */
  done?: boolean;
  /** When it was marked done, epoch ms. Missing for ones marked before the time was saved. */
  doneAt?: number;
  /** Which calendar and event to update when marking it done; real events only. */
  calendarId?: string;
  eventId?: string;
  /** The guests the user could tell about completing it: set only when they organise the event. */
  tell?: Person[];
  /** The guests have already been told, so completing it again won't email them twice. */
  told?: boolean;
}

/** A calendar event with no location the map can show. */
export interface UnplacedMission {
  id: string;
  title: string;
  date: string;
  start: string;
  allDay?: boolean;
  url?: string;
}

export interface Appreciation {
  name: string;
  /** The line as shown, "Maya will appreciate this" unless the user reworded it. */
  line: string;
  why?: string;
}

/** Someone the user has had events with, offered when tagging people on a new mission. */
export interface Person {
  name: string;
  email: string;
}

/** Where "you" start from: Sydney CBD (Martin Place). */
export const HOME: [number, number] = [151.2093, -33.8678];

export const CITY_VIEW = { center: [151.2150, -33.8760] as [number, number], zoom: 12.4 };

export const MISSIONS: Mission[] = [
  {
    id: "pitch",
    category: "main",
    icon: "case",
    title: "Investor pitch prep",
    summary: "Final run-through of the seed deck with Priya before Monday.",
    date: "2026-12-11",
    start: "09:00",
    end: "10:30",
    place: "Harbourside Co-work",
    address: "Barangaroo Avenue, Barangaroo",
    with: "Priya",
    coords: [151.2017, -33.8616],
    description:
      "Bring the updated metrics slide and the new pricing page screenshots.\nPriya wants to time the full pitch twice, then go through likely questions on churn and runway.",
  },
  {
    id: "maya",
    category: "main",
    initials: "Ma",
    title: "Lunch with Maya",
    summary: "Catch up with Maya about the design role. She is bringing her portfolio.",
    date: "2026-12-11",
    start: "12:30",
    end: "13:30",
    place: "Little Fig Kitchen",
    address: "Crown Street, Surry Hills",
    with: "Maya",
    appreciate: { name: "Maya", line: "Maya will appreciate this", why: "She's been waiting to show someone her portfolio." },
    coords: [151.2130, -33.8850],
    description: "Booked under Maya. Outdoor table if the weather holds.",
  },
  {
    id: "sam",
    category: "main",
    initials: "SA",
    title: "Sam <> Alex",
    summary: "Meet Sam at the Reading Room Friday at 3 pm. Monday also works if needed.",
    date: "2026-12-11",
    start: "15:00",
    end: "15:45",
    place: "The Reading Room",
    address: "Oxford Street, Paddington",
    with: "Sam",
    coords: [151.2265, -33.8845],
    description:
      "Hey Alex, thanks for getting back to me. Here is the new proposed time. Otherwise Monday afternoon is also free on my side.\n\nAgenda: partnership terms, timeline for the pilot, who owns onboarding.",
  },
  {
    id: "demo",
    category: "main",
    icon: "star",
    title: "Demo day",
    summary: "Ten-minute live demo on the main stage, followed by investor meetings.",
    date: "2026-12-12",
    start: "10:00",
    end: "16:00",
    place: "Ferry Point Hall",
    address: "Circular Quay West, The Rocks",
    coords: [151.2090, -33.8590],
    description:
      "Doors open 9:30. Speaker check-in at the side entrance.\nLaptop, HDMI adapter, clicker, backup video of the demo on a USB stick.",
  },
  {
    id: "review",
    category: "main",
    initials: "QR",
    title: "Quarterly review",
    summary: "Walk the team through Q4 results and set the first goals for next year.",
    date: "2026-12-14",
    start: "11:00",
    end: "12:00",
    place: "Studio 9",
    address: "Miller Street, North Sydney",
    coords: [151.2070, -33.8395],
    description: "Pre-read goes out Friday. Everyone brings one win and one thing to stop doing.",
  },
  {
    id: "gym",
    category: "side",
    icon: "dumb",
    title: "Leg day",
    summary: "Squats, lunges, and the rowing finisher.",
    date: "2026-12-11",
    start: "07:00",
    end: "08:00",
    place: "IronWorks Gym",
    address: "Oxford Street, Bondi Junction",
    coords: [151.2480, -33.8915],
    description: "",
  },
  {
    id: "jordan",
    category: "side",
    initials: "Jo",
    title: "Dinner with Jordan",
    summary: "Grab a cue and some dinner with Jordan at Corner Pocket Pool Hall.",
    date: "2026-12-11",
    start: "19:00",
    end: "21:00",
    place: "Corner Pocket Pool Hall",
    address: "King Street, Newtown",
    with: "Jordan",
    coords: [151.1790, -33.8975],
    description: "",
  },
  {
    id: "swap",
    category: "side",
    icon: "ppl",
    title: "Pixel holiday swap",
    summary: "Bring a small handmade or secondhand gift for the white elephant swap, Saturday at 2 pm.",
    date: "2026-12-12",
    start: "14:00",
    end: "17:00",
    place: "The Pixel Loft",
    address: "Abercrombie Street, Chippendale",
    coords: [151.1975, -33.8870],
    description:
      "The Pixel Loft is celebrating the festive season with a white elephant gift exchange, holiday games, music and crafts. Free to attend, but bring a small handmade or secondhand gift valued under $15.\n\nHot chocolate, a cookie table, and a photo corner. Kids welcome until 4 pm.",
  },
  {
    id: "run",
    category: "side",
    initials: "RC",
    title: "Run club",
    summary: "Easy 5 km loop along the beach and coastal walk, coffee after.",
    date: "2026-12-13",
    start: "08:00",
    end: "09:00",
    place: "Bondi Promenade",
    address: "Campbell Parade, Bondi Beach",
    coords: [151.2745, -33.8905],
    description: "Meet at the north end of the promenade. Pace groups for 5:30 and 6:30 per km.",
  },
  {
    id: "game",
    category: "side",
    initials: "WG",
    title: "Watch the game",
    summary: "Semi-final at the Anchor with the usual crew.",
    date: "2026-12-13",
    start: "19:30",
    end: "22:00",
    place: "The Anchor",
    address: "Darling Street, Balmain",
    coords: [151.1800, -33.8590],
    description: "Tables reserved under Lee. Tip-off 8 pm.",
  },
  {
    id: "coffee",
    category: "side",
    icon: "coffee",
    title: "Coffee with Rosa",
    summary: "Quick catch-up before the weekend.",
    date: "2026-12-14",
    start: "17:30",
    end: "18:00",
    place: "Summit Roasters",
    address: "Glebe Point Road, Glebe",
    coords: [151.1860, -33.8790],
    description: "",
  },
  {
    id: "block",
    category: "other",
    icon: "clock",
    title: "Focus block",
    summary: "No meetings. Write the onboarding spec.",
    date: "2026-12-14",
    start: "14:00",
    end: "16:00",
    place: "Home office",
    address: "Redfern Street, Redfern",
    coords: [151.2040, -33.8930],
    description: "",
  },
];

export const CATEGORIES: { key: MissionCategory; name: string; icon: IconKey }[] = [
  { key: "main", name: "Main missions", icon: "star" },
  { key: "side", name: "Side missions", icon: "flag" },
  { key: "other", name: "Other", icon: "dots" },
];

export const COMPLETED = { name: "Completed", icon: "check" } as const;

export const CATEGORY_LABEL: Record<MissionCategory, string> = {
  main: "Main mission",
  side: "Side mission",
  other: "Other",
};
