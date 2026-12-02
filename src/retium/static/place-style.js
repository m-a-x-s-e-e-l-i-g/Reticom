export const PLACE_COLOR = "#ad9774";
export const POLICE_COLOR = "#8db9d0";
export const DAYLIGHT_MILITARY = "#762b2e";
export const POLICE_KINDS = ["police_station", "police_property"];
export const AIRFIELD_KINDS = ["airfield", "airstrip", "runway"];

export function policeIconCanvas() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 48;
  const ctx = canvas.getContext("2d");
  ctx.scale(2, 2);
  const shield = new Path2D("M12 2 20 5V11C20 16 17 19 12 22 7 19 4 16 4 11V5Z");
  ctx.lineWidth = 1.7;
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#10171b";
  ctx.fillStyle = POLICE_COLOR;
  ctx.fill(shield);
  ctx.stroke(shield);
  ctx.fillStyle = "#10171b";
  ctx.fill(new Path2D("M12 6 13.5 9.6 17.4 10 14.5 12.6 15.4 16.5 12 14.4 8.6 16.5 9.5 12.6 6.6 10 10.5 9.6Z"));
  return canvas;
}
