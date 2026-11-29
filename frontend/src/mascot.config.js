// One entry per brand theme. A theme = a mascot + a colour file in src/themes/.
// To add a theme later: add an entry here, drop pictures in public/mascot/<id>/ and copy src/themes/panda.css.
export const BRANDS = {
  panda: { id: "panda", name: "Panda", scale: 1.1, moods: ["idle"] }, // scale: picture height = size x scale (use ~1.45 for a tall, standing character)
};

export const BRAND = BRANDS.panda; // the only theme for now

// mood: idle | happy | reading | oops. A brand lists in `moods` the pictures it really has (e.g. add "happy" once happy.png exists);
// other moods only change the animation and reuse idle.png.
export const mascotSrc = (mood, brand = BRAND) => `/mascot/${brand.id}/${mood}.png`;
