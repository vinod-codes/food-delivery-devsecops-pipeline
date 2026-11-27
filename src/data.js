// FoodFleet demo data: restaurants and their menus.
// All names and dishes are invented for this demo project.

const restaurants = [
  {
    id: 'r1',
    name: 'Spice Route Kitchen',
    cuisine: 'North Indian',
    rating: 4.5,
    deliveryMinutes: 35,
    area: 'Koramangala',
  },
  {
    id: 'r2',
    name: 'Bengaluru Biryani House',
    cuisine: 'Biryani',
    rating: 4.3,
    deliveryMinutes: 40,
    area: 'Indiranagar',
  },
  {
    id: 'r3',
    name: 'Green Bowl Co.',
    cuisine: 'Healthy Bowls',
    rating: 4.6,
    deliveryMinutes: 25,
    area: 'HSR Layout',
  },
  {
    id: 'r4',
    name: 'Dosa Corner',
    cuisine: 'South Indian',
    rating: 4.2,
    deliveryMinutes: 20,
    area: 'Jayanagar',
  },
];

const menus = {
  r1: [
    { id: 'm1', name: 'Butter Chicken', price: 249, veg: false, description: 'Creamy tomato gravy with tandoori chicken.' },
    { id: 'm2', name: 'Paneer Tikka Masala', price: 219, veg: true, description: 'Char-grilled paneer in spiced masala.' },
    { id: 'm3', name: 'Garlic Naan', price: 49, veg: true, description: 'Tandoor-baked flatbread with garlic butter.' },
    { id: 'm4', name: 'Dal Makhani', price: 179, veg: true, description: 'Slow-cooked black lentils with cream.' },
  ],
  r2: [
    { id: 'm5', name: 'Hyderabadi Chicken Biryani', price: 229, veg: false, description: 'Fragrant basmati layered with spiced chicken.' },
    { id: 'm6', name: 'Veg Biryani', price: 169, veg: true, description: 'Basmati rice with seasonal vegetables and saffron.' },
    { id: 'm7', name: 'Mirchi Ka Salan', price: 59, veg: true, description: 'Classic biryani accompaniment.' },
    { id: 'm8', name: 'Chicken 65', price: 189, veg: false, description: 'Spicy fried chicken bites.' },
  ],
  r3: [
    { id: 'm9', name: 'Quinoa Buddha Bowl', price: 259, veg: true, description: 'Quinoa, roasted vegetables, hummus and seeds.' },
    { id: 'm10', name: 'Grilled Chicken Salad Bowl', price: 279, veg: false, description: 'Grilled chicken, greens and lemon dressing.' },
    { id: 'm11', name: 'Fresh Orange Juice', price: 99, veg: true, description: 'Cold-pressed oranges, no added sugar.' },
  ],
  r4: [
    { id: 'm12', name: 'Masala Dosa', price: 99, veg: true, description: 'Crisp dosa with spiced potato filling.' },
    { id: 'm13', name: 'Idli Sambar (2 pc)', price: 79, veg: true, description: 'Steamed rice cakes with sambar and chutney.' },
    { id: 'm14', name: 'Filter Coffee', price: 39, veg: true, description: 'South Indian filter coffee with frothed milk.' },
  ],
};

module.exports = { restaurants, menus };
