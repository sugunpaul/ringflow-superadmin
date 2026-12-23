/**
 * The two demo organizations. Everything created from these definitions is
 * SAMPLE DATA. Phone numbers use Ofcom's ranges reserved for TV and radio
 * (+44 1632 960xxx, +44 7700 900xxx), and emails use example.com.
 */

export interface DemoUser {
  key: string;
  email: string;
  fullName: string;
  jobTitle: string;
  role: "client_admin" | "client_staff";
  /** Staff only. Admins hold every permission. */
  permissions: string[];
}

export interface DemoOrganization {
  name: string;
  slug: string;
  seed: number;
  pronunciation: string;
  users: DemoUser[];
  settings: Record<string, unknown>;
  phoneNumbers: { e164: string; label: string; is_primary: boolean }[];
  customers: string[];
  topics: string[];
  plan: {
    plan_id: "starter" | "professional" | "enterprise";
    plan_name: string;
    plan_price: number;
    call_minutes_allowance: number;
    whatsapp_message_allowance: number;
    team_member_limit: number;
  };
}

export const DEMO_ORGANIZATIONS: DemoOrganization[] = [
  {
    name: "Sunrise Hotel",
    slug: "sunrise-hotel",
    seed: 0.21,
    pronunciation: "SUN-rise Ho-TELL",
    users: [
      {
        key: "sunrise_admin",
        email: "sunrise.admin@example.com",
        fullName: "Amelia Hart",
        jobTitle: "General Manager",
        role: "client_admin",
        permissions: [],
      },
      {
        key: "sunrise_frontdesk",
        email: "sunrise.frontdesk@example.com",
        fullName: "Daniel Brooks",
        jobTitle: "Front Desk Agent",
        role: "client_staff",
        permissions: ["view_calls", "view_enquiries", "manage_enquiries", "view_whatsapp"],
      },
      {
        key: "sunrise_reservations",
        email: "sunrise.reservations@example.com",
        fullName: "Leah Turner",
        jobTitle: "Reservations Lead",
        role: "client_staff",
        permissions: [
          "view_calls",
          "manage_calls",
          "view_enquiries",
          "manage_enquiries",
          "view_whatsapp",
          "manage_whatsapp",
          "view_reports",
          "manage_team",
        ],
      },
    ],
    settings: {
      business_email: "hello@sunrise-hotel.example.com",
      business_phone: "+44 1632 960001",
      address_line1: "12 Marine Parade",
      city: "Brighton",
      region: "East Sussex",
      postal_code: "BN2 1TL",
      country: "United Kingdom",
      website: "https://sunrise-hotel.example.com",
      timezone: "Europe/London",
      working_days: [1, 2, 3, 4, 5, 6, 7],
      opening_time: "07:00",
      closing_time: "23:00",
    },
    phoneNumbers: [
      { e164: "+441632960001", label: "Reception", is_primary: true },
      { e164: "+441632960002", label: "Reservations", is_primary: false },
    ],
    customers: [
      "Olivia Bennett", "Harry Clarke", "Isla Murphy", "George Walsh", "Ava Robinson",
      "Jack Thompson", "Mia Hughes", "Noah Wright", "Emily Ward", "Leo Palmer",
    ],
    topics: [
      "Room availability for the weekend",
      "Sea-view room upgrade",
      "Group booking for a wedding party",
      "Late check-out request",
      "Restaurant table for Saturday",
      "Airport transfer",
      "Conference room hire",
    ],
    plan: {
      plan_id: "professional",
      plan_name: "Professional",
      plan_price: 149,
      call_minutes_allowance: 1500,
      whatsapp_message_allowance: 1000,
      team_member_limit: 10,
    },
  },
  {
    name: "Green Valley Resorts",
    slug: "green-valley-resorts",
    seed: 0.67,
    pronunciation: "Green VAL-ee Re-ZORTS",
    users: [
      {
        key: "greenvalley_admin",
        email: "greenvalley.admin@example.com",
        fullName: "Oliver Grant",
        jobTitle: "Resort Director",
        role: "client_admin",
        permissions: [],
      },
      {
        key: "greenvalley_guestservices",
        email: "greenvalley.guestservices@example.com",
        fullName: "Sofia Ramirez",
        jobTitle: "Guest Services",
        role: "client_staff",
        permissions: ["view_calls", "view_enquiries", "manage_enquiries", "view_whatsapp"],
      },
      {
        key: "greenvalley_events",
        email: "greenvalley.events@example.com",
        fullName: "Noah Fischer",
        jobTitle: "Events Coordinator",
        role: "client_staff",
        permissions: ["view_enquiries", "manage_enquiries"],
      },
    ],
    settings: {
      business_email: "stay@green-valley.example.com",
      business_phone: "+44 1632 960101",
      address_line1: "Valley Road",
      city: "Windermere",
      region: "Cumbria",
      postal_code: "LA23 1AA",
      country: "United Kingdom",
      website: "https://green-valley.example.com",
      timezone: "Europe/London",
      working_days: [1, 2, 3, 4, 5, 6],
      opening_time: "08:00",
      closing_time: "20:00",
    },
    phoneNumbers: [
      { e164: "+441632960101", label: "Main line", is_primary: true },
      { e164: "+441632960102", label: "Spa & activities", is_primary: false },
      { e164: "+441632960103", label: "Events", is_primary: false },
    ],
    customers: [
      "Sophie Turner", "Ethan Price", "Grace Hall", "Lucas Green", "Chloe King",
      "Oscar Baker", "Ruby Lewis", "Henry Scott", "Ella Young", "Arthur Hill",
    ],
    topics: [
      "Lodge availability in half-term",
      "Spa day package",
      "Corporate retreat for 30 guests",
      "Dog-friendly cabins",
      "Guided hiking tour",
      "Wedding venue viewing",
    ],
    plan: {
      plan_id: "starter",
      plan_name: "Starter",
      plan_price: 59,
      call_minutes_allowance: 600,
      whatsapp_message_allowance: 500,
      team_member_limit: 5,
    },
  },
];
