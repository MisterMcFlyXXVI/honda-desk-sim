/**
 * Hand-authored used-car walkaround facts. Each one is taken ONLY from entries tagged
 * `honda_info_center` in used-breakpoints.json (tests check that the key numbers/trims appear there).
 * No logic here; src/game/questions.ts turns them into multiple-choice questions.
 */
export interface UsedFact {
  model: 'CR-V' | 'Civic' | 'Passport';
  year: number;
  prompt: string;
  correct: string;
  wrong: [string, string, string];
  explain: string;
  /** Substrings that must all appear in a `honda_info_center` breakpoint for this model+year (validated by tests). */
  evidence: string[];
}

export const USED_FACTS: readonly UsedFact[] = [
  // CR-V 2020
  { model: 'CR-V', year: 2020, prompt: 'How much horsepower does the 2020 CR-V 1.5L turbo make?', correct: '190 hp', wrong: ['175 hp', '180 hp', '212 hp'], explain: '212 hp is the 2020 CR-V Hybrid system output; the 1.5L turbo is 190 hp.', evidence: ['190 hp'] },
  { model: 'CR-V', year: 2020, prompt: 'On a 2020 CR-V, where is Honda Sensing available?', correct: 'Standard on all four trims (LX, EX, EX-L, Touring)', wrong: ['Touring only', 'EX and above', 'Optional package on LX'], explain: 'Honda Sensing is listed on all four 2020 trims.', evidence: ['all four trims'] },
  { model: 'CR-V', year: 2020, prompt: 'How big is the 2020 CR-V audio display?', correct: '7-inch', wrong: ['5-inch', '8-inch', '9-inch'], explain: 'The 2020 sheet lists a 7-inch audio display.', evidence: ['7-inch'] },
  // CR-V 2022
  { model: 'CR-V', year: 2022, prompt: 'Which 2022 CR-V trim does NOT have Blind Spot Information?', correct: 'LX', wrong: ['EX', 'EX-L', 'Touring'], explain: 'Blind Spot Information is not on the 2022 LX.', evidence: ['Blind Spot Information is not on LX'] },
  { model: 'CR-V', year: 2022, prompt: 'Which of these trims was offered on the 2022 CR-V?', correct: 'Special Edition', wrong: ['Sport Touring Hybrid', 'TrailSport', 'Sport-L Hybrid'], explain: '2022 trims: LX, Special Edition, EX, EX-L, Touring.', evidence: ['Special Edition'] },
  { model: 'CR-V', year: 2022, prompt: 'What is the 2022 CR-V Hybrid system output?', correct: '212 hp', wrong: ['190 hp', '204 hp', '200 hp'], explain: 'The hybrid was still 212 hp in 2022; 204 hp came with the 2024 two-motor hybrid.', evidence: ['212 hp'] },
  // CR-V 2024
  { model: 'CR-V', year: 2024, prompt: 'Which 2024 CR-V trims get the 9-inch screen with wireless CarPlay?', correct: 'EX-L, Sport-L Hybrid and Sport Touring Hybrid', wrong: ['Every trim', 'LX, EX and Sport Hybrid', 'Sport Touring Hybrid only'], explain: 'LX, EX and Sport Hybrid have a 7-inch screen with wired smartphone link.', evidence: ['Wireless CarPlay', 'EX-L, Sport-L Hybrid and Sport Touring Hybrid'] },
  { model: 'CR-V', year: 2024, prompt: 'What is the 2024 CR-V Hybrid horsepower?', correct: '204 hp', wrong: ['190 hp', '212 hp', '215 hp'], explain: 'Gas 190 hp; hybrid 204 hp with e-CVT.', evidence: ['hybrid 204 hp'] },
  { model: 'CR-V', year: 2024, prompt: 'How many trims does the 2024 CR-V lineup have?', correct: 'Six', wrong: ['Four', 'Five', 'Seven'], explain: 'LX, EX, Sport Hybrid, EX-L, Sport-L Hybrid, Sport Touring Hybrid.', evidence: ['Sport Touring Hybrid', 'Sport Hybrid'] },
  // CR-V 2025
  { model: 'CR-V', year: 2025, prompt: 'Which trim is NOT part of the 2025 CR-V lineup?', correct: 'TrailSport Hybrid', wrong: ['Sport Touring Hybrid', 'Sport-L Hybrid', 'EX-L'], explain: 'The 2025 lineup matches 2024; TrailSport arrived later.', evidence: ['no TrailSport yet'] },
  { model: 'CR-V', year: 2025, prompt: 'How many trims does the 2025 CR-V have?', correct: 'Six (same as 2024)', wrong: ['Four', 'Five', 'Seven'], explain: 'Same six trims as 2024.', evidence: ['Same six trims'] },
  { model: 'CR-V', year: 2025, prompt: 'Which hybrid trim tops the 2025 CR-V lineup?', correct: 'Sport Touring Hybrid', wrong: ['TrailSport Hybrid', 'Touring Hybrid', 'Sport-L Hybrid'], explain: 'Sport Touring Hybrid is the top of the six-trim 2025 lineup (no TrailSport yet).', evidence: ['Same six trims', 'no TrailSport'] },
  // Civic 2023
  { model: 'Civic', year: 2023, prompt: 'What horsepower does the 2023 Civic Sedan 2.0L make?', correct: '158 hp @ 6,500 rpm', wrong: ['150 hp @ 6,500 rpm', '180 hp @ 6,000 rpm', '141 hp @ 6,000 rpm'], explain: 'The 2.0L i-VTEC is 158 hp; the 1.5T is 180 hp.', evidence: ['158 hp @ 6,500'] },
  { model: 'Civic', year: 2023, prompt: 'Which 2023 Civic Sedan trims get the 1.5L turbo (180 hp)?', correct: 'EX and above', wrong: ['LX only', 'Every trim', 'Touring only'], explain: 'The 1.5T is listed for EX and above.', evidence: ['EX and above'] },
  { model: 'Civic', year: 2023, prompt: 'Is Honda Sensing on the base 2023 Civic LX?', correct: 'Yes, it is in the base LX equipment list', wrong: ['No, EX and above only', 'Only as a dealer option', 'Touring only'], explain: 'Honda Sensing features appear in the base LX list.', evidence: ['base LX'] },
  // Civic 2024
  { model: 'Civic', year: 2024, prompt: 'What does the 2024 Civic Sedan 1.5L turbo make?', correct: '180 hp', wrong: ['158 hp', '174 hp', '200 hp'], explain: 'Same engine lineup as 2023.', evidence: ['180 hp'] },
  { model: 'Civic', year: 2024, prompt: 'What does the 2024 Civic Sedan 2.0L make?', correct: '158 hp', wrong: ['150 hp', '141 hp', '180 hp'], explain: 'The 2.0L was 158 hp through 2024; 2025 moved to the 150 hp Atkinson engine.', evidence: ['158 hp'] },
  { model: 'Civic', year: 2024, prompt: 'Which engine pair did the 2024 Civic Sedan offer?', correct: '2.0L (158 hp) and 1.5L turbo (180 hp)', wrong: ['2.0L (150 hp) and a hybrid', '1.5L turbo only', '2.4L (185 hp) and 1.5L turbo'], explain: 'No hybrid yet in 2024.', evidence: ['2.0L 158 hp and 1.5T 180 hp'] },
  // Civic 2025
  { model: 'Civic', year: 2025, prompt: 'What is the 2025 Civic Hybrid system output?', correct: '200 hp', wrong: ['158 hp', '180 hp', '141 hp'], explain: 'The 2.0L engine makes 141 hp; the two-motor system is 200 hp.', evidence: ['200 hp system'] },
  { model: 'Civic', year: 2025, prompt: 'How much does the 2025 Civic 2.0L Atkinson-cycle engine make?', correct: '150 hp', wrong: ['158 hp', '141 hp', '200 hp'], explain: 'The 2025 gas engine is the 150 hp Atkinson-cycle 2.0L.', evidence: ['150 hp'] },
  { model: 'Civic', year: 2025, prompt: 'What does the engine alone make in the 2025 Civic Hybrid?', correct: '141 hp (200 hp combined system)', wrong: ['150 hp', '180 hp', '200 hp from the engine alone'], explain: '2.0L 141 hp engine, 200 hp system.', evidence: ['141 hp'] },
  // Passport 2020
  { model: 'Passport', year: 2020, prompt: 'What does the 2020 Passport V6 make?', correct: '280 hp / 262 lb-ft', wrong: ['250 hp / 262 lb-ft', '285 hp / 262 lb-ft', '280 hp / 300 lb-ft'], explain: '3.5L V6, 280 hp and 262 lb-ft.', evidence: ['280 hp', '262 lb-ft'] },
  { model: 'Passport', year: 2020, prompt: 'Which transmission does the 2020 Passport use?', correct: '9-speed automatic', wrong: ['6-speed automatic', '8-speed automatic', 'CVT'], explain: 'A 9-speed automatic.', evidence: ['9-speed'] },
  { model: 'Passport', year: 2020, prompt: 'Which 2020 Passport trim does NOT have Blind Spot Information?', correct: 'Sport', wrong: ['EX-L', 'Touring', 'Elite'], explain: 'Honda Sensing was standard on all trims; Blind Spot Information is not on Sport.', evidence: ['Blind Spot Information not on Sport'] },
  // Passport 2022
  { model: 'Passport', year: 2022, prompt: 'Which trim is part of the 2022 Passport lineup?', correct: 'TrailSport', wrong: ['Sport', 'Touring', 'Black Edition'], explain: '2022 trims: EX-L, TrailSport, Elite.', evidence: ['EX-L, TrailSport, Elite'] },
  { model: 'Passport', year: 2022, prompt: 'How many trims did the 2022 Passport offer?', correct: 'Three', wrong: ['Two', 'Four', 'Five'], explain: 'EX-L, TrailSport and Elite.', evidence: ['EX-L, TrailSport, Elite'] },
  { model: 'Passport', year: 2022, prompt: 'Which 2020 Passport trim is gone from the 2022 lineup?', correct: 'Touring', wrong: ['EX-L', 'Elite', 'TrailSport'], explain: '2020: Sport, EX-L, Touring, Elite. 2022: EX-L, TrailSport, Elite.', evidence: ['EX-L, TrailSport, Elite'] },
  // Passport 2024
  { model: 'Passport', year: 2024, prompt: 'Which smartphone link does the 2024 Passport have?', correct: 'Wired CarPlay on an 8-inch display', wrong: ['Wireless CarPlay on a 12.3-inch display', 'Wireless CarPlay on an 8-inch display', 'No CarPlay'], explain: 'Wired CarPlay with the 8-inch display; wireless came with the 2026 redesign.', evidence: ['8-inch display, wired CarPlay'] },
  { model: 'Passport', year: 2024, prompt: 'Which trim joined the Passport lineup by 2024?', correct: 'Black Edition', wrong: ['Sport', 'Touring', 'RTL'], explain: '2024 trims: EX-L, TrailSport, Black Edition.', evidence: ['Black Edition'] },
  { model: 'Passport', year: 2024, prompt: 'How many trims did the 2024 Passport offer?', correct: 'Three', wrong: ['Two', 'Four', 'Five'], explain: 'EX-L, TrailSport, Black Edition.', evidence: ['EX-L, TrailSport, Black Edition'] },
  // Passport 2025
  { model: 'Passport', year: 2025, prompt: 'What does the 2025 Passport V6 make?', correct: '280 hp', wrong: ['250 hp', '285 hp', '310 hp'], explain: '285 hp arrived with the 2026 model.', evidence: ['280 hp'] },
  { model: 'Passport', year: 2025, prompt: 'What is the 2025 Passport ground clearance (per Honda sheet)?', correct: '8.1 in', wrong: ['7.4 in', '8.3 in', '9.6 in'], explain: '8.1 in per the sheet; the 2027 TrailSport is 9.6 in.', evidence: ['8.1 in'] },
  { model: 'Passport', year: 2025, prompt: 'Which trim was in the 2025 Passport lineup?', correct: 'Black Edition', wrong: ['RTL', 'Touring', 'TrailSport Elite'], explain: '2025 trims: EX-L, TrailSport, Black Edition.', evidence: ['Black Edition'] },
];
