/**
 * Commission grids read from the insurers' circulars. Rates are the maximums printed there; state and RTO exceptions are in the detail text, not applied.
 * Oriental: circular HO/MKTG/2026-27/CR-8811, in force 1 July 2026 to 31 March 2027.
 * National: master circular 39/2026-27, remuneration plus reward, Q3 only: 1 October to 31 December 2026.
 * New India: the one-page "Q3 2026-27 Motor Commission" sheet (motor only), 1 October to 31 December 2026.
 */
export interface GridRow { group: string; label: string; rate: string | null; detail: string }
export interface GridSection { id: string; title: string; rows: GridRow[] }

export const ORIENTAL_GRID: GridSection[] = [
  {
    "id": "health",
    "title": "Health",
    "rows": [
      {
        "group": "Retail health",
        "label": "Eldest member up to 45 yrs, fresh",
        "rate": "30% of premium",
        "detail": "Individual / retail"
      },
      {
        "group": "Retail health",
        "label": "Eldest member up to 45 yrs, renewal",
        "rate": "30% of premium",
        "detail": "Same rate for fresh and renewal"
      },
      {
        "group": "Retail health",
        "label": "46 to 60 yrs, fresh",
        "rate": "20% of premium",
        "detail": ""
      },
      {
        "group": "Retail health",
        "label": "46 to 60 yrs, renewal",
        "rate": "20% of premium",
        "detail": ""
      },
      {
        "group": "Retail health",
        "label": "Above 60 yrs, fresh",
        "rate": "10% of premium",
        "detail": ""
      },
      {
        "group": "Retail health",
        "label": "Above 60 yrs, renewal",
        "rate": "10% of premium",
        "detail": ""
      },
      {
        "group": "Retail health",
        "label": "Youth plan, up to 45 yrs",
        "rate": "35% of premium",
        "detail": "Oriental Youth Eco Care, SI 10 lakh and above; 30% below that"
      },
      {
        "group": "Retail health",
        "label": "Overseas Mediclaim",
        "rate": "30% of premium",
        "detail": ""
      },
      {
        "group": "Group and others",
        "label": "Group health",
        "rate": "7.5% of premium",
        "detail": "Loaded additionally in the premium"
      },
      {
        "group": "Group and others",
        "label": "Port-in business (retail)",
        "rate": "15% of premium",
        "detail": "Out-of-pocket limit, eldest up to 45; 10% for 46 to 55; nil above 55"
      },
      {
        "group": "Oriental only",
        "label": "Sampoorna Swasthya Suraksha, fresh, up to 45 yrs",
        "rate": "40% of premium",
        "detail": "Royal plan, SI 10 lakh and above. Premium 30 to 35%, Elite 30 to 35%"
      }
    ]
  },
  {
    "id": "two-wheeler",
    "title": "Two-wheeler",
    "rows": [
      {
        "group": "Scooter",
        "label": "New vehicle, bundled (first year)",
        "rate": "OD 40% · TP 90%",
        "detail": "Scooters of any cc; pan India"
      },
      {
        "group": "Scooter",
        "label": "Package policy, Up to 5 yrs",
        "rate": "50% on net premium (OD + TP)",
        "detail": "Pan India"
      },
      {
        "group": "Scooter",
        "label": "Package policy, 5 to 10 yrs",
        "rate": "50% on net premium (OD + TP)",
        "detail": "Pan India"
      },
      {
        "group": "Scooter",
        "label": "Package policy, 10 to 15 yrs",
        "rate": "50% on net premium (OD + TP)",
        "detail": "Pan India"
      },
      {
        "group": "Scooter",
        "label": "Package policy, Above 15 yrs",
        "rate": "20% on net premium (OD + TP)",
        "detail": "Pan India"
      },
      {
        "group": "Scooter",
        "label": "Standalone OD, up to 10 yrs",
        "rate": "OD 20%",
        "detail": "Till the validity of the RC"
      },
      {
        "group": "Scooter",
        "label": "Standalone OD, above 10 yrs",
        "rate": "OD 20%",
        "detail": ""
      },
      {
        "group": "Scooter",
        "label": "Liability only, up to 10 yrs",
        "rate": "TP 20%",
        "detail": "Tamil Nadu, Kerala, Karnataka, Assam, MP, Chhattisgarh: 7.5%"
      },
      {
        "group": "Scooter",
        "label": "Liability only, above 10 yrs",
        "rate": "TP 20%",
        "detail": "Tamil Nadu, Kerala, Karnataka, Assam, MP, Chhattisgarh: 7.5%"
      },
      {
        "group": "Bike up to 150cc",
        "label": "New vehicle, bundled (first year)",
        "rate": "OD 30% · TP 90%",
        "detail": "Discount 40 to 70%: 25 / 85. Above 70%: 20 / 80. MP and Assam: flat 5% on net"
      },
      {
        "group": "Bike up to 150cc",
        "label": "Package policy, Up to 5 yrs",
        "rate": "30% on net premium (OD + TP)",
        "detail": "MP and Assam: flat 5%"
      },
      {
        "group": "Bike up to 150cc",
        "label": "Package policy, 5 to 10 yrs",
        "rate": "30% on net premium (OD + TP)",
        "detail": "MP and Assam: flat 5%"
      },
      {
        "group": "Bike up to 150cc",
        "label": "Package policy, 10 to 15 yrs",
        "rate": "30% on net premium (OD + TP)",
        "detail": "MP and Assam: flat 5%"
      },
      {
        "group": "Bike up to 150cc",
        "label": "Package policy, Above 15 yrs",
        "rate": "20% on net premium (OD + TP)",
        "detail": "MP and Assam: flat 5%"
      },
      {
        "group": "Bike up to 150cc",
        "label": "Standalone OD, up to 10 yrs",
        "rate": "OD 20%",
        "detail": "Till the validity of the RC"
      },
      {
        "group": "Bike up to 150cc",
        "label": "Standalone OD, above 10 yrs",
        "rate": "OD 20%",
        "detail": ""
      },
      {
        "group": "Bike up to 150cc",
        "label": "Liability only, up to 10 yrs",
        "rate": "TP 20%",
        "detail": "Tamil Nadu, Kerala, Karnataka, Assam, MP, Chhattisgarh: 7.5%"
      },
      {
        "group": "Bike up to 150cc",
        "label": "Liability only, above 10 yrs",
        "rate": "TP 20%",
        "detail": "Tamil Nadu, Kerala, Karnataka, Assam, MP, Chhattisgarh: 7.5%"
      },
      {
        "group": "Bike 150 to 350cc",
        "label": "New vehicle, bundled (first year)",
        "rate": "OD 25% · TP 85%",
        "detail": "Discount 40 to 70%: 20 / 80. Above 70%: 20 / 60. Tamil Nadu, Kerala, Karnataka, Chhattisgarh, MP, Assam: flat 5% on net"
      },
      {
        "group": "Bike 150 to 350cc",
        "label": "Package policy, Up to 5 yrs",
        "rate": "20% on net premium (OD + TP)",
        "detail": "TN, Kerala, Karnataka, Assam, Chhattisgarh: flat 5%"
      },
      {
        "group": "Bike 150 to 350cc",
        "label": "Package policy, 5 to 10 yrs",
        "rate": "20% on net premium (OD + TP)",
        "detail": "TN, Kerala, Karnataka, Assam, Chhattisgarh: flat 5%"
      },
      {
        "group": "Bike 150 to 350cc",
        "label": "Package policy, 10 to 15 yrs",
        "rate": "20% on net premium (OD + TP)",
        "detail": "TN, Kerala, Karnataka, Assam, Chhattisgarh: flat 5%"
      },
      {
        "group": "Bike 150 to 350cc",
        "label": "Package policy, Above 15 yrs",
        "rate": "15% on net premium (OD + TP)",
        "detail": "TN, Kerala, Karnataka, Assam, Chhattisgarh: flat 5%"
      },
      {
        "group": "Bike 150 to 350cc",
        "label": "Standalone OD, up to 10 yrs",
        "rate": "OD 20%",
        "detail": "Till the validity of the RC"
      },
      {
        "group": "Bike 150 to 350cc",
        "label": "Standalone OD, above 10 yrs",
        "rate": "OD 20%",
        "detail": ""
      },
      {
        "group": "Bike 150 to 350cc",
        "label": "Liability only, up to 10 yrs",
        "rate": "TP 20%",
        "detail": "Tamil Nadu, Kerala, Karnataka, Assam, MP, Chhattisgarh: 7.5%"
      },
      {
        "group": "Bike 150 to 350cc",
        "label": "Liability only, above 10 yrs",
        "rate": "TP 20%",
        "detail": "Tamil Nadu, Kerala, Karnataka, Assam, MP, Chhattisgarh: 7.5%"
      },
      {
        "group": "Bike above 350cc",
        "label": "New vehicle, bundled (first year)",
        "rate": "OD 20% · TP 50%",
        "detail": "Discount 30 to 60%: 15 / 40. Above 60%: 10 / 10. Kerala and Assam: flat 5% on net"
      },
      {
        "group": "Bike above 350cc",
        "label": "Package policy, Up to 5 yrs",
        "rate": "10% on net premium (OD + TP)",
        "detail": "Kerala and Assam: flat 2.5%"
      },
      {
        "group": "Bike above 350cc",
        "label": "Package policy, 5 to 10 yrs",
        "rate": "10% on net premium (OD + TP)",
        "detail": "Kerala and Assam: flat 2.5%"
      },
      {
        "group": "Bike above 350cc",
        "label": "Package policy, 10 to 15 yrs",
        "rate": "10% on net premium (OD + TP)",
        "detail": "Kerala and Assam: flat 2.5%"
      },
      {
        "group": "Bike above 350cc",
        "label": "Package policy, Above 15 yrs",
        "rate": "5% on net premium (OD + TP)",
        "detail": "Kerala and Assam: flat 2.5%"
      },
      {
        "group": "Bike above 350cc",
        "label": "Standalone OD, up to 10 yrs",
        "rate": "OD 20%",
        "detail": "Till the validity of the RC"
      },
      {
        "group": "Bike above 350cc",
        "label": "Standalone OD, above 10 yrs",
        "rate": "OD 20%",
        "detail": ""
      },
      {
        "group": "Bike above 350cc",
        "label": "Liability only, up to 10 yrs",
        "rate": "TP 20%",
        "detail": "Tamil Nadu, Kerala, Karnataka, Assam, MP, Chhattisgarh: 7.5%"
      },
      {
        "group": "Bike above 350cc",
        "label": "Liability only, above 10 yrs",
        "rate": "TP 20%",
        "detail": "Tamil Nadu, Kerala, Karnataka, Assam, MP, Chhattisgarh: 7.5%"
      }
    ]
  },
  {
    "id": "car",
    "title": "Private car",
    "rows": [
      {
        "group": "Bundled and long term",
        "label": "New car, bundled (1+3)",
        "rate": "OD 40% · TP 60%",
        "detail": "Discount 40 to 70%: 35 / 55. Above 70%: 20 / 50"
      },
      {
        "group": "Bundled and long term",
        "label": "Bundled, second year onwards",
        "rate": null,
        "detail": ""
      },
      {
        "group": "Package (comprehensive)",
        "label": "Up to 3 yrs",
        "rate": "20% on net premium (OD + TP)",
        "detail": ""
      },
      {
        "group": "Package (comprehensive)",
        "label": "3 to 10 yrs",
        "rate": "20% on net premium (OD + TP)",
        "detail": ""
      },
      {
        "group": "Package (comprehensive)",
        "label": "10 to 15 yrs",
        "rate": "20% on net premium (OD + TP)",
        "detail": ""
      },
      {
        "group": "Package (comprehensive)",
        "label": "Above 15 yrs",
        "rate": "20% on net premium (OD + TP)",
        "detail": ""
      },
      {
        "group": "Standalone OD",
        "label": "Up to 10 yrs",
        "rate": "OD 20%",
        "detail": ""
      },
      {
        "group": "Standalone OD",
        "label": "Above 10 yrs",
        "rate": null,
        "detail": ""
      },
      {
        "group": "Liability only",
        "label": "Up to 10 yrs",
        "rate": "TP 20%",
        "detail": ""
      },
      {
        "group": "Liability only",
        "label": "Above 10 yrs",
        "rate": "TP 20%",
        "detail": ""
      },
      {
        "group": "Liability only",
        "label": "New car, 3 year SATP",
        "rate": "TP 20%",
        "detail": ""
      }
    ]
  },
  {
    "id": "goods",
    "title": "Goods vehicles",
    "rows": [
      {
        "group": "Package policy",
        "label": "Up to 2,000 kg",
        "rate": "55% on net premium (OD + TP)",
        "detail": ""
      },
      {
        "group": "Package policy",
        "label": "2,000 to 3,500 kg",
        "rate": "50% on net premium (OD + TP)",
        "detail": "Tamil Nadu, UP, MP: 20%"
      },
      {
        "group": "Package policy",
        "label": "3,500 to 7,500 kg",
        "rate": "40% on net premium (OD + TP)",
        "detail": "UP, MP, Haryana, Tamil Nadu, Kerala: 15%"
      },
      {
        "group": "Package policy",
        "label": "7,500 to 10,000 kg",
        "rate": "20% on net premium (OD + TP)",
        "detail": "Tamil Nadu: 15%"
      },
      {
        "group": "Package policy",
        "label": "10,000 to 12,500 kg",
        "rate": "5% on net premium (OD + TP)",
        "detail": "2.5% if discount above 60%"
      },
      {
        "group": "Package policy",
        "label": "12,500 to 20,000 kg",
        "rate": "5% on net premium (OD + TP)",
        "detail": "2.5% if discount above 60%"
      },
      {
        "group": "Package policy",
        "label": "20,000 to 25,000 kg",
        "rate": "15% on net premium (OD + TP)",
        "detail": "10% if discount above 80%"
      },
      {
        "group": "Package policy",
        "label": "25,000 to 34,000 kg",
        "rate": "10% on net premium (OD + TP)",
        "detail": "5% if discount above 70%. Rajasthan, Haryana, MP, Kerala, Karnataka, Assam: lower"
      },
      {
        "group": "Package policy",
        "label": "34,000 to 40,000 kg",
        "rate": "7.5% on net premium (OD + TP)",
        "detail": "5% at 60 to 70% discount, nil above 70%"
      },
      {
        "group": "Package policy",
        "label": "40,000 to 50,000 kg",
        "rate": "OD 5% · TP 2.5%",
        "detail": "Discount up to 50%"
      },
      {
        "group": "Package policy",
        "label": "Above 50,000 kg",
        "rate": "2.5% on net premium (OD + TP)",
        "detail": "Nil if discount above 40%"
      },
      {
        "group": "Liability only (TP)",
        "label": "Up to 2,000 kg",
        "rate": "TP 55%",
        "detail": ""
      },
      {
        "group": "Liability only (TP)",
        "label": "2,000 to 3,500 kg",
        "rate": "TP 50%",
        "detail": ""
      },
      {
        "group": "Liability only (TP)",
        "label": "3,500 to 7,500 kg",
        "rate": "TP 40%",
        "detail": ""
      },
      {
        "group": "Liability only (TP)",
        "label": "7,500 to 10,000 kg",
        "rate": "TP 20%",
        "detail": ""
      },
      {
        "group": "Liability only (TP)",
        "label": "10,000 to 12,500 kg",
        "rate": "TP 2.5%",
        "detail": ""
      },
      {
        "group": "Liability only (TP)",
        "label": "12,500 to 20,000 kg",
        "rate": "TP 2.5%",
        "detail": ""
      },
      {
        "group": "Liability only (TP)",
        "label": "20,000 to 25,000 kg",
        "rate": "TP 10%",
        "detail": ""
      },
      {
        "group": "Liability only (TP)",
        "label": "25,000 to 34,000 kg",
        "rate": "TP 5%",
        "detail": ""
      },
      {
        "group": "Liability only (TP)",
        "label": "34,000 to 40,000 kg",
        "rate": "TP 2.5%",
        "detail": ""
      },
      {
        "group": "Liability only (TP)",
        "label": "40,000 to 50,000 kg",
        "rate": "TP 2.5%",
        "detail": ""
      },
      {
        "group": "Liability only (TP)",
        "label": "Above 50,000 kg",
        "rate": "TP 0%",
        "detail": ""
      }
    ]
  },
  {
    "id": "passenger",
    "title": "Passenger vehicles",
    "rows": [
      {
        "group": "3-wheeler, up to 6 passengers",
        "label": "New vehicle, package",
        "rate": "45% on net premium (OD + TP)",
        "detail": ""
      },
      {
        "group": "3-wheeler, up to 6 passengers",
        "label": "1 to 5 yrs, package",
        "rate": "35% on net premium (OD + TP)",
        "detail": ""
      },
      {
        "group": "3-wheeler, up to 6 passengers",
        "label": "5 to 10 yrs, package",
        "rate": "35% on net premium (OD + TP)",
        "detail": ""
      },
      {
        "group": "3-wheeler, up to 6 passengers",
        "label": "10 to 15 yrs, package",
        "rate": "35% on net premium (OD + TP)",
        "detail": ""
      },
      {
        "group": "3-wheeler, up to 6 passengers",
        "label": "Liability only",
        "rate": "TP 5%",
        "detail": ""
      },
      {
        "group": "3-wheeler, above 6 passengers",
        "label": "New vehicle, package",
        "rate": "25% on net premium (OD + TP)",
        "detail": ""
      },
      {
        "group": "3-wheeler, above 6 passengers",
        "label": "1 to 15 yrs, package",
        "rate": "15% on net premium (OD + TP)",
        "detail": ""
      },
      {
        "group": "3-wheeler, above 6 passengers",
        "label": "Liability only",
        "rate": "TP 5%",
        "detail": ""
      },
      {
        "group": "Taxi (4-wheeler, up to 6 passengers)",
        "label": "New vehicle, package",
        "rate": "20% on net premium (OD + TP)",
        "detail": ""
      },
      {
        "group": "Taxi (4-wheeler, up to 6 passengers)",
        "label": "Up to 5 yrs, package",
        "rate": "15% on net premium (OD + TP)",
        "detail": ""
      },
      {
        "group": "Taxi (4-wheeler, up to 6 passengers)",
        "label": "5 to 10 yrs, package",
        "rate": "15% on net premium (OD + TP)",
        "detail": ""
      },
      {
        "group": "Taxi (4-wheeler, up to 6 passengers)",
        "label": "10 to 15 yrs, package",
        "rate": "15% on net premium (OD + TP)",
        "detail": ""
      },
      {
        "group": "Taxi (4-wheeler, up to 6 passengers)",
        "label": "Liability only",
        "rate": "TP 5%",
        "detail": ""
      },
      {
        "group": "Bus / van (Oriental: 7 to 17 seats; National: 7 to 30)",
        "label": "New vehicle, package",
        "rate": "15% on net premium (OD + TP)",
        "detail": ""
      },
      {
        "group": "Bus / van (Oriental: 7 to 17 seats; National: 7 to 30)",
        "label": "Up to 5 yrs, package",
        "rate": "15% on net premium (OD + TP)",
        "detail": ""
      },
      {
        "group": "Bus / van (Oriental: 7 to 17 seats; National: 7 to 30)",
        "label": "5 to 10 yrs, package",
        "rate": "15% on net premium (OD + TP)",
        "detail": ""
      },
      {
        "group": "Bus / van (Oriental: 7 to 17 seats; National: 7 to 30)",
        "label": "10 to 15 yrs, package",
        "rate": "15% on net premium (OD + TP)",
        "detail": ""
      },
      {
        "group": "Bus / van (Oriental: 7 to 17 seats; National: 7 to 30)",
        "label": "Liability only",
        "rate": "TP 5%",
        "detail": ""
      },
      {
        "group": "Large bus (Oriental: 18 to 36 seats; National: above 30)",
        "label": "Up to 10 yrs, package",
        "rate": "OD 7.5% · TP 2.5%",
        "detail": ""
      },
      {
        "group": "Large bus (Oriental: 18 to 36 seats; National: above 30)",
        "label": "10 to 15 yrs, package",
        "rate": "OD 5% · TP 2.5%",
        "detail": ""
      },
      {
        "group": "Large bus (Oriental: 18 to 36 seats; National: above 30)",
        "label": "Liability only",
        "rate": "TP 0%",
        "detail": ""
      },
      {
        "group": "2-wheeler passenger carrying",
        "label": "Up to 15 yrs, package",
        "rate": "10% on net premium (OD + TP)",
        "detail": ""
      },
      {
        "group": "2-wheeler passenger carrying",
        "label": "Liability only",
        "rate": "TP 0%",
        "detail": ""
      },
      {
        "group": "School and staff buses",
        "label": "New and up to 10 yrs, package",
        "rate": "65% on net premium (OD + TP)",
        "detail": "Oriental: up to 15 yrs"
      },
      {
        "group": "School and staff buses",
        "label": "10 to 15 yrs, package",
        "rate": "65% on net premium (OD + TP)",
        "detail": ""
      },
      {
        "group": "School and staff buses",
        "label": "Liability only",
        "rate": "TP 45%",
        "detail": ""
      }
    ]
  },
  {
    "id": "other-motor",
    "title": "Other motor",
    "rows": [
      {
        "group": "Ambulance",
        "label": "Package, up to 10 yrs",
        "rate": "20% on net premium (OD + TP)",
        "detail": "Oriental: up to 15 yrs"
      },
      {
        "group": "Ambulance",
        "label": "Package, 10 to 15 yrs",
        "rate": "20% on net premium (OD + TP)",
        "detail": ""
      },
      {
        "group": "Ambulance",
        "label": "Liability only",
        "rate": "TP 20%",
        "detail": ""
      },
      {
        "group": "Agricultural tractor and e-rickshaw",
        "label": "New vehicle, package",
        "rate": "55% on net premium (OD + TP)",
        "detail": "Discount above 80%: 45%. Oriental covers tractors only"
      },
      {
        "group": "Agricultural tractor and e-rickshaw",
        "label": "Up to 5 yrs, package",
        "rate": "55% on net premium (OD + TP)",
        "detail": ""
      },
      {
        "group": "Agricultural tractor and e-rickshaw",
        "label": "5 to 10 yrs, package",
        "rate": "55% on net premium (OD + TP)",
        "detail": ""
      },
      {
        "group": "Agricultural tractor and e-rickshaw",
        "label": "10 to 15 yrs, package",
        "rate": "55% on net premium (OD + TP)",
        "detail": ""
      },
      {
        "group": "Agricultural tractor and e-rickshaw",
        "label": "Liability only",
        "rate": "TP 20%",
        "detail": ""
      },
      {
        "group": "Other miscellaneous D (JCB and similar)",
        "label": "Package, up to 10 yrs",
        "rate": "OD 12.5% · TP 8%",
        "detail": ""
      },
      {
        "group": "Other miscellaneous D (JCB and similar)",
        "label": "Package, 10 to 15 yrs",
        "rate": "OD 10% · TP 8%",
        "detail": ""
      },
      {
        "group": "Other miscellaneous D (JCB and similar)",
        "label": "Liability only",
        "rate": "TP 8%",
        "detail": ""
      },
      {
        "group": "Motor trade (classes E, F, G)",
        "label": "Package",
        "rate": "10% on net premium (OD + TP)",
        "detail": ""
      },
      {
        "group": "Standalone CPA",
        "label": "All vehicles",
        "rate": "TP 25%",
        "detail": ""
      }
    ]
  },
  {
    "id": "fire",
    "title": "Fire",
    "rows": [
      {
        "group": "Product",
        "label": "Bharat Griha Raksha / home (BGR)",
        "rate": "42.5% of premium",
        "detail": ""
      },
      {
        "group": "Product",
        "label": "Large risk",
        "rate": "17.5% of premium",
        "detail": ""
      },
      {
        "group": "Product",
        "label": "Terrorism pool",
        "rate": "5% of premium",
        "detail": ""
      },
      {
        "group": "Occupancy (sample)",
        "label": "Office premises (1007)",
        "rate": "36% of premium",
        "detail": ""
      },
      {
        "group": "Occupancy (sample)",
        "label": "Hospitals and clinics (1006)",
        "rate": "36% of premium",
        "detail": ""
      },
      {
        "group": "Occupancy (sample)",
        "label": "Schools and colleges (1005)",
        "rate": "36% of premium",
        "detail": ""
      },
      {
        "group": "Occupancy (sample)",
        "label": "Cafes, restaurants, hotels (1017)",
        "rate": "36% of premium",
        "detail": ""
      },
      {
        "group": "Occupancy (sample)",
        "label": "Motor vehicle showroom (1026)",
        "rate": "26% of premium",
        "detail": ""
      },
      {
        "group": "Occupancy (sample)",
        "label": "Motor vehicle garages (2076)",
        "rate": "36% of premium",
        "detail": ""
      },
      {
        "group": "Occupancy (sample)",
        "label": "Cement factories (2041)",
        "rate": "26% of premium",
        "detail": ""
      },
      {
        "group": "Occupancy (sample)",
        "label": "Paint factories, water based (2140)",
        "rate": "26% of premium",
        "detail": ""
      },
      {
        "group": "Occupancy (sample)",
        "label": "Plastic goods manufacturing (2148)",
        "rate": "6% of premium",
        "detail": ""
      },
      {
        "group": "Occupancy (sample)",
        "label": "Chemical manufacturing, others (2044)",
        "rate": "6% of premium",
        "detail": ""
      },
      {
        "group": "Occupancy (sample)",
        "label": "Cardboard box manufacturing (2033)",
        "rate": "6% of premium",
        "detail": ""
      },
      {
        "group": "Occupancy (sample)",
        "label": "Jute mills (2111)",
        "rate": "7.5% of premium",
        "detail": ""
      }
    ]
  },
  {
    "id": "engineering",
    "title": "Engineering",
    "rows": [
      {
        "group": "Annual policies",
        "label": "BPP / CECR / DOS (preferred risk)",
        "rate": "21% of premium",
        "detail": "Annual policies: BPP, CECR, DOS, CPM, MBD, EEI"
      },
      {
        "group": "Annual policies",
        "label": "CPM / MI / EEI",
        "rate": "21% of premium",
        "detail": ""
      },
      {
        "group": "Project policies",
        "label": "CAR / EAR / MCE and similar, SI up to ₹2,500 cr",
        "rate": "27.5% of premium",
        "detail": "Plus 5% for residential, commercial, hotels, hospitals, roads and similar"
      },
      {
        "group": "Project policies",
        "label": "CAR / EAR / MCE and similar, SI above ₹2,500 cr",
        "rate": "21.5% of premium",
        "detail": ""
      }
    ]
  },
  {
    "id": "marine",
    "title": "Marine",
    "rows": [
      {
        "group": "Marine",
        "label": "Marine cargo",
        "rate": "16% of premium",
        "detail": ""
      },
      {
        "group": "Marine",
        "label": "Marine hull, port package",
        "rate": "17.5% of premium",
        "detail": ""
      },
      {
        "group": "Marine",
        "label": "Marine hull, builder risk",
        "rate": "17.5% of premium",
        "detail": ""
      },
      {
        "group": "Marine",
        "label": "Marine hull, all other",
        "rate": "17.5% of premium",
        "detail": ""
      }
    ]
  },
  {
    "id": "misc",
    "title": "Miscellaneous",
    "rows": [
      {
        "group": "Retail packages",
        "label": "Shopkeepers, householder, office package",
        "rate": "26.5% of premium",
        "detail": "Also Sampurn Udyam Suraksha, jewellers block"
      },
      {
        "group": "Retail packages",
        "label": "Individual personal accident",
        "rate": "21.5% of premium",
        "detail": ""
      },
      {
        "group": "Liability and others",
        "label": "Public / product / employer liability, professional indemnity",
        "rate": "21.5% of premium",
        "detail": ""
      },
      {
        "group": "Liability and others",
        "label": "Money insurance, carrier's liability",
        "rate": "21.5% of premium",
        "detail": ""
      },
      {
        "group": "Liability and others",
        "label": "Event cancellation (not cricket)",
        "rate": "21.5% of premium",
        "detail": ""
      },
      {
        "group": "Liability and others",
        "label": "Cyber insurance",
        "rate": "16.5% of premium",
        "detail": "Other miscellaneous retail"
      },
      {
        "group": "Liability and others",
        "label": "Film insurance / production package",
        "rate": "18% of premium",
        "detail": ""
      },
      {
        "group": "Liability and others",
        "label": "Surety bond",
        "rate": "12.5% of premium",
        "detail": "Up to, with HO approval"
      },
      {
        "group": "Group and rural",
        "label": "Group personal accident",
        "rate": "7.5% of premium",
        "detail": "Loaded in the premium"
      },
      {
        "group": "Group and rural",
        "label": "Cattle",
        "rate": null,
        "detail": ""
      },
      {
        "group": "Group and rural",
        "label": "Crop insurance",
        "rate": null,
        "detail": ""
      }
    ]
  }
];

export const NATIONAL_GRID: GridSection[] = [
  {
    "id": "health",
    "title": "Health",
    "rows": [
      {
        "group": "Retail health",
        "label": "Eldest member up to 45 yrs, fresh",
        "rate": "34.5% of premium",
        "detail": "National Mediclaim; 37.5% for Super Top-Up, Young India, Vidyarthi, Critical Illness"
      },
      {
        "group": "Retail health",
        "label": "Eldest member up to 45 yrs, renewal",
        "rate": "27.5% of premium",
        "detail": "National Mediclaim; 32.5% for Super Top-Up, Young India"
      },
      {
        "group": "Retail health",
        "label": "46 to 60 yrs, fresh",
        "rate": "20% of premium",
        "detail": "Other retail health products"
      },
      {
        "group": "Retail health",
        "label": "46 to 60 yrs, renewal",
        "rate": "16% of premium",
        "detail": ""
      },
      {
        "group": "Retail health",
        "label": "Above 60 yrs, fresh",
        "rate": "7.5% of premium",
        "detail": ""
      },
      {
        "group": "Retail health",
        "label": "Above 60 yrs, renewal",
        "rate": "9% of premium",
        "detail": ""
      },
      {
        "group": "Retail health",
        "label": "Youth plan, up to 45 yrs",
        "rate": "37.5% of premium",
        "detail": "National Young India Mediclaim, fresh; 32.5% renewal"
      },
      {
        "group": "Retail health",
        "label": "Overseas Mediclaim",
        "rate": "22.5% of premium",
        "detail": "Business and holiday plan"
      },
      {
        "group": "Group and others",
        "label": "Group health",
        "rate": "9% of premium",
        "detail": "12% for credit-linked, up to 5 yrs"
      },
      {
        "group": "Group and others",
        "label": "Port-in business (retail)",
        "rate": null,
        "detail": ""
      },
      {
        "group": "Oriental only",
        "label": "Sampoorna Swasthya Suraksha, fresh, up to 45 yrs",
        "rate": null,
        "detail": ""
      }
    ]
  },
  {
    "id": "two-wheeler",
    "title": "Two-wheeler",
    "rows": [
      {
        "group": "Scooter",
        "label": "New vehicle, bundled (first year)",
        "rate": "OD 27.5% · TP 30%",
        "detail": "Hero, Bajaj, Yamaha: 10% OD, 0% TP"
      },
      {
        "group": "Scooter",
        "label": "Package policy, Up to 5 yrs",
        "rate": "OD 20% · TP 20%",
        "detail": ""
      },
      {
        "group": "Scooter",
        "label": "Package policy, 5 to 10 yrs",
        "rate": "OD 20% · TP 15%",
        "detail": ""
      },
      {
        "group": "Scooter",
        "label": "Package policy, 10 to 15 yrs",
        "rate": "OD 15% · TP 15%",
        "detail": ""
      },
      {
        "group": "Scooter",
        "label": "Package policy, Above 15 yrs",
        "rate": "OD 10% · TP 10%",
        "detail": ""
      },
      {
        "group": "Scooter",
        "label": "Standalone OD, up to 10 yrs",
        "rate": "OD 25%",
        "detail": ""
      },
      {
        "group": "Scooter",
        "label": "Standalone OD, above 10 yrs",
        "rate": "OD 5%",
        "detail": ""
      },
      {
        "group": "Scooter",
        "label": "Liability only, up to 10 yrs",
        "rate": "TP 15%",
        "detail": "Hero/Bajaj/Yamaha: nil"
      },
      {
        "group": "Scooter",
        "label": "Liability only, above 10 yrs",
        "rate": "TP 10%",
        "detail": ""
      },
      {
        "group": "Bike up to 150cc",
        "label": "New vehicle, bundled (first year)",
        "rate": "OD 27.5% · TP 30%",
        "detail": "Hero, Bajaj, Yamaha: 10% OD, 0% TP"
      },
      {
        "group": "Bike up to 150cc",
        "label": "Package policy, Up to 5 yrs",
        "rate": "OD 20% · TP 20%",
        "detail": ""
      },
      {
        "group": "Bike up to 150cc",
        "label": "Package policy, 5 to 10 yrs",
        "rate": "OD 20% · TP 15%",
        "detail": ""
      },
      {
        "group": "Bike up to 150cc",
        "label": "Package policy, 10 to 15 yrs",
        "rate": "OD 15% · TP 15%",
        "detail": ""
      },
      {
        "group": "Bike up to 150cc",
        "label": "Package policy, Above 15 yrs",
        "rate": "OD 10% · TP 10%",
        "detail": ""
      },
      {
        "group": "Bike up to 150cc",
        "label": "Standalone OD, up to 10 yrs",
        "rate": "OD 25%",
        "detail": ""
      },
      {
        "group": "Bike up to 150cc",
        "label": "Standalone OD, above 10 yrs",
        "rate": "OD 5%",
        "detail": ""
      },
      {
        "group": "Bike up to 150cc",
        "label": "Liability only, up to 10 yrs",
        "rate": "TP 15%",
        "detail": "Hero/Bajaj/Yamaha: nil"
      },
      {
        "group": "Bike up to 150cc",
        "label": "Liability only, above 10 yrs",
        "rate": "TP 10%",
        "detail": ""
      },
      {
        "group": "Bike 150 to 350cc",
        "label": "New vehicle, bundled (first year)",
        "rate": "OD 27.5% · TP 30%",
        "detail": "Hero, Bajaj, Yamaha: 10% OD, 0% TP"
      },
      {
        "group": "Bike 150 to 350cc",
        "label": "Package policy, Up to 5 yrs",
        "rate": "OD 20% · TP 20%",
        "detail": ""
      },
      {
        "group": "Bike 150 to 350cc",
        "label": "Package policy, 5 to 10 yrs",
        "rate": "OD 20% · TP 15%",
        "detail": ""
      },
      {
        "group": "Bike 150 to 350cc",
        "label": "Package policy, 10 to 15 yrs",
        "rate": "OD 15% · TP 15%",
        "detail": ""
      },
      {
        "group": "Bike 150 to 350cc",
        "label": "Package policy, Above 15 yrs",
        "rate": "OD 10% · TP 10%",
        "detail": ""
      },
      {
        "group": "Bike 150 to 350cc",
        "label": "Standalone OD, up to 10 yrs",
        "rate": "OD 25%",
        "detail": ""
      },
      {
        "group": "Bike 150 to 350cc",
        "label": "Standalone OD, above 10 yrs",
        "rate": "OD 5%",
        "detail": ""
      },
      {
        "group": "Bike 150 to 350cc",
        "label": "Liability only, up to 10 yrs",
        "rate": "TP 15%",
        "detail": "Hero/Bajaj/Yamaha: nil"
      },
      {
        "group": "Bike 150 to 350cc",
        "label": "Liability only, above 10 yrs",
        "rate": "TP 10%",
        "detail": ""
      },
      {
        "group": "Bike above 350cc",
        "label": "New vehicle, bundled (first year)",
        "rate": "OD 27.5% · TP 30%",
        "detail": "Hero, Bajaj, Yamaha: 10% OD, 0% TP"
      },
      {
        "group": "Bike above 350cc",
        "label": "Package policy, Up to 5 yrs",
        "rate": "OD 20% · TP 20%",
        "detail": ""
      },
      {
        "group": "Bike above 350cc",
        "label": "Package policy, 5 to 10 yrs",
        "rate": "OD 20% · TP 15%",
        "detail": ""
      },
      {
        "group": "Bike above 350cc",
        "label": "Package policy, 10 to 15 yrs",
        "rate": "OD 15% · TP 15%",
        "detail": ""
      },
      {
        "group": "Bike above 350cc",
        "label": "Package policy, Above 15 yrs",
        "rate": "OD 10% · TP 10%",
        "detail": ""
      },
      {
        "group": "Bike above 350cc",
        "label": "Standalone OD, up to 10 yrs",
        "rate": "OD 25%",
        "detail": ""
      },
      {
        "group": "Bike above 350cc",
        "label": "Standalone OD, above 10 yrs",
        "rate": "OD 5%",
        "detail": ""
      },
      {
        "group": "Bike above 350cc",
        "label": "Liability only, up to 10 yrs",
        "rate": "TP 15%",
        "detail": "Hero/Bajaj/Yamaha: nil"
      },
      {
        "group": "Bike above 350cc",
        "label": "Liability only, above 10 yrs",
        "rate": "TP 10%",
        "detail": ""
      }
    ]
  },
  {
    "id": "car",
    "title": "Private car",
    "rows": [
      {
        "group": "Bundled and long term",
        "label": "New car, bundled (1+3)",
        "rate": "OD 35% · TP 35%",
        "detail": "31 restricted RTOs: 20 / 15. Long term 3+3: 30 / 35"
      },
      {
        "group": "Bundled and long term",
        "label": "Bundled, second year onwards",
        "rate": "OD 0% · TP 35%",
        "detail": "Restricted RTOs: 0 / 15. Long term 3+3 second year: 25 / 35"
      },
      {
        "group": "Package (comprehensive)",
        "label": "Up to 3 yrs",
        "rate": "OD 25% · TP 35%",
        "detail": "Restricted RTOs: 20 / 15"
      },
      {
        "group": "Package (comprehensive)",
        "label": "3 to 10 yrs",
        "rate": "OD 25% · TP 35%",
        "detail": "Restricted RTOs: 20 / 15"
      },
      {
        "group": "Package (comprehensive)",
        "label": "10 to 15 yrs",
        "rate": "OD 15% · TP 30%",
        "detail": "Restricted RTOs: 10 / 10"
      },
      {
        "group": "Package (comprehensive)",
        "label": "Above 15 yrs",
        "rate": "OD 5% · TP 25%",
        "detail": "Restricted RTOs: 5 / 10"
      },
      {
        "group": "Standalone OD",
        "label": "Up to 10 yrs",
        "rate": "OD 30%",
        "detail": "Restricted RTOs: 20"
      },
      {
        "group": "Standalone OD",
        "label": "Above 10 yrs",
        "rate": "OD 5%",
        "detail": ""
      },
      {
        "group": "Liability only",
        "label": "Up to 10 yrs",
        "rate": "TP 35%",
        "detail": "Restricted RTOs: 15"
      },
      {
        "group": "Liability only",
        "label": "Above 10 yrs",
        "rate": "TP 35%",
        "detail": "Restricted RTOs: 15"
      },
      {
        "group": "Liability only",
        "label": "New car, 3 year SATP",
        "rate": "TP 35%",
        "detail": "Restricted RTOs: 20"
      }
    ]
  },
  {
    "id": "goods",
    "title": "Goods vehicles",
    "rows": [
      {
        "group": "Package policy",
        "label": "Up to 2,000 kg",
        "rate": "OD 35% · TP 55%",
        "detail": ""
      },
      {
        "group": "Package policy",
        "label": "2,000 to 3,500 kg",
        "rate": "OD 35% · TP 50%",
        "detail": ""
      },
      {
        "group": "Package policy",
        "label": "3,500 to 7,500 kg",
        "rate": "OD 30% · TP 30%",
        "detail": ""
      },
      {
        "group": "Package policy",
        "label": "7,500 to 10,000 kg",
        "rate": "OD 15% · TP 15%",
        "detail": "National band 7,500 to 16,500 kg"
      },
      {
        "group": "Package policy",
        "label": "10,000 to 12,500 kg",
        "rate": "OD 15% · TP 15%",
        "detail": "National band 7,500 to 16,500 kg"
      },
      {
        "group": "Package policy",
        "label": "12,500 to 20,000 kg",
        "rate": "OD 15% · TP 15%",
        "detail": ""
      },
      {
        "group": "Package policy",
        "label": "20,000 to 25,000 kg",
        "rate": "OD 15% · TP 15%",
        "detail": ""
      },
      {
        "group": "Package policy",
        "label": "25,000 to 34,000 kg",
        "rate": "OD 15% · TP 15%",
        "detail": ""
      },
      {
        "group": "Package policy",
        "label": "34,000 to 40,000 kg",
        "rate": "OD 10% · TP 10%",
        "detail": ""
      },
      {
        "group": "Package policy",
        "label": "40,000 to 50,000 kg",
        "rate": "OD 2.5% · TP 2.5%",
        "detail": "National 44,000 to 48,000 kg: 5 / 2.5"
      },
      {
        "group": "Package policy",
        "label": "Above 50,000 kg",
        "rate": "OD 2.5% · TP 2.5%",
        "detail": ""
      },
      {
        "group": "Liability only (TP)",
        "label": "Up to 2,000 kg",
        "rate": "TP 55%",
        "detail": ""
      },
      {
        "group": "Liability only (TP)",
        "label": "2,000 to 3,500 kg",
        "rate": "TP 50%",
        "detail": ""
      },
      {
        "group": "Liability only (TP)",
        "label": "3,500 to 7,500 kg",
        "rate": "TP 30%",
        "detail": ""
      },
      {
        "group": "Liability only (TP)",
        "label": "7,500 to 10,000 kg",
        "rate": "TP 15%",
        "detail": ""
      },
      {
        "group": "Liability only (TP)",
        "label": "10,000 to 12,500 kg",
        "rate": "TP 15%",
        "detail": ""
      },
      {
        "group": "Liability only (TP)",
        "label": "12,500 to 20,000 kg",
        "rate": "TP 15%",
        "detail": ""
      },
      {
        "group": "Liability only (TP)",
        "label": "20,000 to 25,000 kg",
        "rate": "TP 15%",
        "detail": ""
      },
      {
        "group": "Liability only (TP)",
        "label": "25,000 to 34,000 kg",
        "rate": "TP 15%",
        "detail": ""
      },
      {
        "group": "Liability only (TP)",
        "label": "34,000 to 40,000 kg",
        "rate": "TP 7.5%",
        "detail": ""
      },
      {
        "group": "Liability only (TP)",
        "label": "40,000 to 50,000 kg",
        "rate": "TP 2.5%",
        "detail": ""
      },
      {
        "group": "Liability only (TP)",
        "label": "Above 50,000 kg",
        "rate": "TP 2.5%",
        "detail": ""
      }
    ]
  },
  {
    "id": "passenger",
    "title": "Passenger vehicles",
    "rows": [
      {
        "group": "3-wheeler, up to 6 passengers",
        "label": "New vehicle, package",
        "rate": "OD 30% · TP 35%",
        "detail": ""
      },
      {
        "group": "3-wheeler, up to 6 passengers",
        "label": "1 to 5 yrs, package",
        "rate": "OD 25% · TP 25%",
        "detail": ""
      },
      {
        "group": "3-wheeler, up to 6 passengers",
        "label": "5 to 10 yrs, package",
        "rate": "OD 20% · TP 25%",
        "detail": ""
      },
      {
        "group": "3-wheeler, up to 6 passengers",
        "label": "10 to 15 yrs, package",
        "rate": "OD 5% · TP 20%",
        "detail": ""
      },
      {
        "group": "3-wheeler, up to 6 passengers",
        "label": "Liability only",
        "rate": "TP 10%",
        "detail": ""
      },
      {
        "group": "3-wheeler, above 6 passengers",
        "label": "New vehicle, package",
        "rate": "OD 30% · TP 35%",
        "detail": ""
      },
      {
        "group": "3-wheeler, above 6 passengers",
        "label": "1 to 15 yrs, package",
        "rate": "OD 20% · TP 25%",
        "detail": "National 5 to 10 yrs"
      },
      {
        "group": "3-wheeler, above 6 passengers",
        "label": "Liability only",
        "rate": "TP 10%",
        "detail": ""
      },
      {
        "group": "Taxi (4-wheeler, up to 6 passengers)",
        "label": "New vehicle, package",
        "rate": "OD 20% · TP 15%",
        "detail": ""
      },
      {
        "group": "Taxi (4-wheeler, up to 6 passengers)",
        "label": "Up to 5 yrs, package",
        "rate": "OD 20% · TP 15%",
        "detail": ""
      },
      {
        "group": "Taxi (4-wheeler, up to 6 passengers)",
        "label": "5 to 10 yrs, package",
        "rate": "OD 17.5% · TP 12.5%",
        "detail": ""
      },
      {
        "group": "Taxi (4-wheeler, up to 6 passengers)",
        "label": "10 to 15 yrs, package",
        "rate": "OD 10% · TP 10%",
        "detail": ""
      },
      {
        "group": "Taxi (4-wheeler, up to 6 passengers)",
        "label": "Liability only",
        "rate": "TP 15%",
        "detail": "Up to 10 yrs; 7.5% above 10 yrs"
      },
      {
        "group": "Bus / van (Oriental: 7 to 17 seats; National: 7 to 30)",
        "label": "New vehicle, package",
        "rate": "OD 15% · TP 15%",
        "detail": ""
      },
      {
        "group": "Bus / van (Oriental: 7 to 17 seats; National: 7 to 30)",
        "label": "Up to 5 yrs, package",
        "rate": "OD 15% · TP 15%",
        "detail": ""
      },
      {
        "group": "Bus / van (Oriental: 7 to 17 seats; National: 7 to 30)",
        "label": "5 to 10 yrs, package",
        "rate": "OD 12.5% · TP 12.5%",
        "detail": ""
      },
      {
        "group": "Bus / van (Oriental: 7 to 17 seats; National: 7 to 30)",
        "label": "10 to 15 yrs, package",
        "rate": "OD 7.5% · TP 10%",
        "detail": ""
      },
      {
        "group": "Bus / van (Oriental: 7 to 17 seats; National: 7 to 30)",
        "label": "Liability only",
        "rate": "TP 10%",
        "detail": "Up to 10 yrs; 5% above"
      },
      {
        "group": "Large bus (Oriental: 18 to 36 seats; National: above 30)",
        "label": "Up to 10 yrs, package",
        "rate": "OD 2.5% · TP 2.5%",
        "detail": ""
      },
      {
        "group": "Large bus (Oriental: 18 to 36 seats; National: above 30)",
        "label": "10 to 15 yrs, package",
        "rate": "OD 2.5% · TP 2.5%",
        "detail": ""
      },
      {
        "group": "Large bus (Oriental: 18 to 36 seats; National: above 30)",
        "label": "Liability only",
        "rate": "TP 2.5%",
        "detail": ""
      },
      {
        "group": "2-wheeler passenger carrying",
        "label": "Up to 15 yrs, package",
        "rate": "OD 10% · TP 5%",
        "detail": ""
      },
      {
        "group": "2-wheeler passenger carrying",
        "label": "Liability only",
        "rate": "TP 5%",
        "detail": ""
      },
      {
        "group": "School and staff buses",
        "label": "New and up to 10 yrs, package",
        "rate": "OD 60% · TP 60%",
        "detail": ""
      },
      {
        "group": "School and staff buses",
        "label": "10 to 15 yrs, package",
        "rate": "OD 35% · TP 35%",
        "detail": ""
      },
      {
        "group": "School and staff buses",
        "label": "Liability only",
        "rate": "TP 60%",
        "detail": "Up to 10 yrs; 45% above 10 yrs"
      }
    ]
  },
  {
    "id": "other-motor",
    "title": "Other motor",
    "rows": [
      {
        "group": "Ambulance",
        "label": "Package, up to 10 yrs",
        "rate": "OD 15% · TP 5%",
        "detail": ""
      },
      {
        "group": "Ambulance",
        "label": "Package, 10 to 15 yrs",
        "rate": "OD 10% · TP 5%",
        "detail": ""
      },
      {
        "group": "Ambulance",
        "label": "Liability only",
        "rate": "TP 5%",
        "detail": ""
      },
      {
        "group": "Agricultural tractor and e-rickshaw",
        "label": "New vehicle, package",
        "rate": "OD 50% · TP 50%",
        "detail": "National includes e-rickshaw and e-carts"
      },
      {
        "group": "Agricultural tractor and e-rickshaw",
        "label": "Up to 5 yrs, package",
        "rate": "OD 30% · TP 30%",
        "detail": ""
      },
      {
        "group": "Agricultural tractor and e-rickshaw",
        "label": "5 to 10 yrs, package",
        "rate": "OD 20% · TP 25%",
        "detail": ""
      },
      {
        "group": "Agricultural tractor and e-rickshaw",
        "label": "10 to 15 yrs, package",
        "rate": "OD 7.5% · TP 10%",
        "detail": ""
      },
      {
        "group": "Agricultural tractor and e-rickshaw",
        "label": "Liability only",
        "rate": "TP 15%",
        "detail": "Up to 10 yrs; 10% above"
      },
      {
        "group": "Other miscellaneous D (JCB and similar)",
        "label": "Package, up to 10 yrs",
        "rate": "OD 15% · TP 10%",
        "detail": ""
      },
      {
        "group": "Other miscellaneous D (JCB and similar)",
        "label": "Package, 10 to 15 yrs",
        "rate": "OD 10% · TP 7.5%",
        "detail": ""
      },
      {
        "group": "Other miscellaneous D (JCB and similar)",
        "label": "Liability only",
        "rate": "TP 10%",
        "detail": "Up to 10 yrs; 5% above"
      },
      {
        "group": "Motor trade (classes E, F, G)",
        "label": "Package",
        "rate": "OD 10% · TP 5%",
        "detail": ""
      },
      {
        "group": "Standalone CPA",
        "label": "All vehicles",
        "rate": "TP 10%",
        "detail": ""
      }
    ]
  },
  {
    "id": "fire",
    "title": "Fire",
    "rows": [
      {
        "group": "Product",
        "label": "Bharat Griha Raksha / home (BGR)",
        "rate": "45% of premium",
        "detail": "National NBGR / Homeowner, preferred risk"
      },
      {
        "group": "Product",
        "label": "Large risk",
        "rate": "34.5% of premium",
        "detail": "SFSP / IAR up to ₹1,000 cr in top location, preferred risk. Other risk: 31.63%. Non-preferred: 11.5%"
      },
      {
        "group": "Product",
        "label": "Terrorism pool",
        "rate": null,
        "detail": ""
      },
      {
        "group": "Occupancy (sample)",
        "label": "Office premises (1007)",
        "rate": "36.3% of premium",
        "detail": "Preferred risk"
      },
      {
        "group": "Occupancy (sample)",
        "label": "Hospitals and clinics (1006)",
        "rate": "36.3% of premium",
        "detail": "Preferred risk"
      },
      {
        "group": "Occupancy (sample)",
        "label": "Schools and colleges (1005)",
        "rate": "36.3% of premium",
        "detail": "Preferred risk"
      },
      {
        "group": "Occupancy (sample)",
        "label": "Cafes, restaurants, hotels (1017)",
        "rate": "36.3% of premium",
        "detail": "Preferred risk"
      },
      {
        "group": "Occupancy (sample)",
        "label": "Motor vehicle showroom (1026)",
        "rate": "36.3% of premium",
        "detail": "Preferred risk"
      },
      {
        "group": "Occupancy (sample)",
        "label": "Motor vehicle garages (2076)",
        "rate": "36.3% of premium",
        "detail": "Preferred risk"
      },
      {
        "group": "Occupancy (sample)",
        "label": "Cement factories (2041)",
        "rate": "36.3% of premium",
        "detail": "Preferred risk"
      },
      {
        "group": "Occupancy (sample)",
        "label": "Paint factories, water based (2140)",
        "rate": "12% of premium",
        "detail": "Non-preferred risk"
      },
      {
        "group": "Occupancy (sample)",
        "label": "Plastic goods manufacturing (2148)",
        "rate": "12% of premium",
        "detail": "Non-preferred risk"
      },
      {
        "group": "Occupancy (sample)",
        "label": "Chemical manufacturing, others (2044)",
        "rate": "12% of premium",
        "detail": "Non-preferred risk"
      },
      {
        "group": "Occupancy (sample)",
        "label": "Cardboard box manufacturing (2033)",
        "rate": "12% of premium",
        "detail": "Non-preferred risk"
      },
      {
        "group": "Occupancy (sample)",
        "label": "Jute mills (2111)",
        "rate": "12% of premium",
        "detail": "Non-preferred risk"
      }
    ]
  },
  {
    "id": "engineering",
    "title": "Engineering",
    "rows": [
      {
        "group": "Annual policies",
        "label": "BPP / CECR / DOS (preferred risk)",
        "rate": "25% of premium",
        "detail": "Remuneration 12.5% + reward 100% of it"
      },
      {
        "group": "Annual policies",
        "label": "CPM / MI / EEI",
        "rate": "12.5% of premium",
        "detail": ""
      },
      {
        "group": "Project policies",
        "label": "CAR / EAR / MCE and similar, SI up to ₹2,500 cr",
        "rate": "31.25% of premium",
        "detail": "Preferred risk, at most. Base 12.5% plus reward by discount. Non-preferred: 7.5%"
      },
      {
        "group": "Project policies",
        "label": "CAR / EAR / MCE and similar, SI above ₹2,500 cr",
        "rate": "28.75% of premium",
        "detail": "Preferred risk, at most. Non-preferred: 6.25%"
      }
    ]
  },
  {
    "id": "marine",
    "title": "Marine",
    "rows": [
      {
        "group": "Marine",
        "label": "Marine cargo",
        "rate": "21.5% of premium",
        "detail": ""
      },
      {
        "group": "Marine",
        "label": "Marine hull, port package",
        "rate": "21.5% of premium",
        "detail": ""
      },
      {
        "group": "Marine",
        "label": "Marine hull, builder risk",
        "rate": "21.5% of premium",
        "detail": ""
      },
      {
        "group": "Marine",
        "label": "Marine hull, all other",
        "rate": "16.5% of premium",
        "detail": ""
      }
    ]
  },
  {
    "id": "misc",
    "title": "Miscellaneous",
    "rows": [
      {
        "group": "Retail packages",
        "label": "Shopkeepers, householder, office package",
        "rate": "28% of premium",
        "detail": "Fresh to NIC. Own renewal: 24%"
      },
      {
        "group": "Retail packages",
        "label": "Individual personal accident",
        "rate": "28% of premium",
        "detail": "PA other than GPA, fresh. Own renewal: 24%"
      },
      {
        "group": "Liability and others",
        "label": "Public / product / employer liability, professional indemnity",
        "rate": "22.75% of premium",
        "detail": "All other misc / liability, fresh. Own renewal: 21%"
      },
      {
        "group": "Liability and others",
        "label": "Money insurance, carrier's liability",
        "rate": "22.75% of premium",
        "detail": "Fresh. Own renewal: 21%"
      },
      {
        "group": "Liability and others",
        "label": "Event cancellation (not cricket)",
        "rate": "22.75% of premium",
        "detail": ""
      },
      {
        "group": "Liability and others",
        "label": "Cyber insurance",
        "rate": "22.75% of premium",
        "detail": ""
      },
      {
        "group": "Liability and others",
        "label": "Film insurance / production package",
        "rate": "22.75% of premium",
        "detail": ""
      },
      {
        "group": "Liability and others",
        "label": "Surety bond",
        "rate": "17.5% of premium",
        "detail": ""
      },
      {
        "group": "Group and rural",
        "label": "Group personal accident",
        "rate": "20% of premium",
        "detail": "Tailormade GPA. Issued to a bank's account holders: 12.5%"
      },
      {
        "group": "Group and rural",
        "label": "Cattle",
        "rate": "12.5% of premium",
        "detail": ""
      },
      {
        "group": "Group and rural",
        "label": "Crop insurance",
        "rate": "7.5% of premium",
        "detail": ""
      }
    ]
  }
];

/** Commission plus incentive for one class, with the plain commission and the incentive kept in the detail. */
const withIncentive = (od: number, incentive: number, detail = '') => ({
  rate: `OD ${od + incentive}% · TP ${2.5 + incentive}%`,
  detail: [`Commission OD ${od}%, TP 2.5%`, incentive ? `incentive ${incentive}% on each, subject to eligibility` : 'no incentive', detail].filter(Boolean).join('; '),
});
const tpWithIncentive = (incentive: number, detail = '') => ({
  rate: `TP ${2.5 + incentive}%`,
  detail: [`Commission 2.5%`, incentive ? `incentive ${incentive}%, subject to eligibility` : 'no incentive', detail].filter(Boolean).join('; '),
});

const NEW_CAR = '₹1,100 more per policy for 1+3 and 3+3 policies, no eligibility criteria';
const CAR_GROWTH = '2.5% more if the quarter grows by 10%';
const TWO_WHEELER_EXTRA = 'With CPA ₹50 more, 3 year policy ₹150, 5 year policy ₹250';

export const NEW_INDIA_GRID: GridSection[] = [
  { id: 'two-wheeler', title: 'Two-wheeler', rows: [
    { group: 'Package (comprehensive)', label: 'Brand new, up to 1 yr', rate: 'OD 30% · TP 5%', detail: TWO_WHEELER_EXTRA },
    { group: 'Package (comprehensive)', label: '1 to 10 yrs', rate: 'OD 25% · TP 5%', detail: TWO_WHEELER_EXTRA },
    { group: 'Package (comprehensive)', label: 'Above 10 yrs', rate: 'OD 25% · TP 5%', detail: TWO_WHEELER_EXTRA },
    { group: 'Standalone OD', label: '1 to 10 yrs', rate: 'OD 20%', detail: '' },
    { group: 'Standalone OD', label: 'Above 10 yrs', rate: 'OD 5%', detail: '' },
    { group: 'Liability only', label: 'Any age', rate: 'TP 5%', detail: TWO_WHEELER_EXTRA },
  ] },
  { id: 'car', title: 'Private car', rows: [
    { group: 'Package (comprehensive)', label: 'Brand new, up to 1 yr', rate: 'OD 25% · TP 15%', detail: `${NEW_CAR}. ${CAR_GROWTH}` },
    { group: 'Package (comprehensive)', label: '1 to 10 yrs', rate: 'OD 20% · TP 15%', detail: CAR_GROWTH },
    { group: 'Package (comprehensive)', label: 'Above 10 yrs', rate: 'OD 20% · TP 12.5%', detail: CAR_GROWTH },
    { group: 'Standalone OD', label: '1 to 10 yrs', rate: 'OD 20%', detail: CAR_GROWTH },
    { group: 'Standalone OD', label: 'Above 10 yrs', rate: 'OD 5%', detail: CAR_GROWTH },
    { group: 'Liability only', label: 'Any age', rate: 'TP 15%', detail: '' },
  ] },
  { id: 'goods', title: 'Goods vehicles', rows: [
    { group: 'Package policy', label: 'Up to 2,000 kg', rate: 'OD 50% · TP 50%', detail: 'Brand new (first year): OD 55%, TP 50%' },
    { group: 'Package policy', label: '2,000 to 7,500 kg', rate: 'OD 35% · TP 25%', detail: 'Brand new (first year): OD 40%, TP 25%' },
    { group: 'Package policy', label: '7,500 to 30,000 kg', ...withIncentive(10, 4) },
    { group: 'Package policy', label: 'Above 30,000 kg', ...withIncentive(10, 0) },
    { group: 'Liability only (TP)', label: 'Up to 2,000 kg', rate: 'TP 50%', detail: '' },
    { group: 'Liability only (TP)', label: '2,000 to 7,500 kg', rate: 'TP 25%', detail: '' },
    { group: 'Liability only (TP)', label: '7,500 to 30,000 kg', ...tpWithIncentive(4) },
    { group: 'Liability only (TP)', label: 'Above 30,000 kg', ...tpWithIncentive(0) },
  ] },
  { id: 'passenger', title: 'Passenger vehicles', rows: [
    { group: '3-wheeler, up to 6 passengers', label: 'Package policy', ...withIncentive(15, 0) },
    { group: '3-wheeler, up to 6 passengers', label: 'Liability only', ...tpWithIncentive(0) },
    { group: '3-wheeler, up to 6 passengers', label: 'Auto rickshaw, liability only: additional incentive', rate: '₹500 per policy', detail: 'Up to 10 policies a month; ₹600 per policy above 10' },
    { group: '3-wheeler, up to 6 passengers', label: 'E-rickshaw, liability only: additional incentive', rate: '₹250 per policy', detail: 'Up to 10 policies a month; ₹300 per policy above 10' },
    { group: 'Taxi (4-wheeler, up to 6 passengers)', label: 'Package policy', ...withIncentive(15, 10) },
    { group: 'Taxi (4-wheeler, up to 6 passengers)', label: 'Liability only', ...tpWithIncentive(10) },
    { group: 'Taxi (4-wheeler, up to 6 passengers)', label: 'Liability only: additional incentive', rate: '₹1,000 per policy', detail: 'Up to 5 policies a month; ₹1,200 per policy above 5' },
    { group: '4 or more wheels, above 6 passengers', label: 'Package policy', ...withIncentive(15, 5) },
    { group: '4 or more wheels, above 6 passengers', label: 'Liability only', ...tpWithIncentive(5) },
    { group: 'School and staff buses', label: 'School bus, package policy', rate: 'OD 60% · TP 60%', detail: 'Same for every age' },
    { group: 'School and staff buses', label: 'School bus, liability only', rate: 'TP 60%', detail: '' },
    { group: 'School and staff buses', label: 'Staff bus, package policy', rate: 'OD 60% · TP 60%', detail: 'Commission OD 15%, TP 2.5%; incentive OD 45%, TP 57.5%. No eligibility criteria; transfer of business applies' },
    { group: 'School and staff buses', label: 'Staff bus, liability only', rate: 'TP 60%', detail: 'Commission 2.5%; incentive 57.5%. No eligibility criteria; transfer of business applies' },
    { group: 'Electric buses', label: 'Package policy', rate: 'OD 10% · TP 2.5%', detail: 'Above 10 yrs: OD 0%, TP 2.5%' },
    { group: 'Electric buses', label: 'Liability only', rate: 'TP 2.5%', detail: '' },
    { group: '2-wheeler passenger carrying', label: 'Package policy', ...withIncentive(15, 5) },
    { group: '2-wheeler passenger carrying', label: 'Liability only', ...tpWithIncentive(5) },
  ] },
  { id: 'other-motor', title: 'Other motor', rows: [
    { group: 'Agricultural tractors', label: 'Package policy', ...withIncentive(15, 30) },
    { group: 'Agricultural tractors', label: 'Liability only', ...tpWithIncentive(30) },
    { group: 'Trailers', label: 'Package policy', ...withIncentive(15, 5) },
    { group: 'Trailers', label: 'Liability only', ...tpWithIncentive(5) },
    { group: 'Special types of vehicles', label: 'Package policy', ...withIncentive(15, 10) },
    { group: 'Special types of vehicles', label: 'Liability only', ...tpWithIncentive(10) },
  ] },
];
