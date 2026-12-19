export const TABS = ['Showroom', 'My Desk', 'My Garage'] as const;
export type TabId = (typeof TABS)[number];
