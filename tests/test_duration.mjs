import assert from "node:assert/strict";
import {formatDuration,durationLabel,parseDuration} from "../public/assets/duration.js";
for (const [display,minutes] of [["0:05",5],["0:30",30],["1",60],["1:30",90],["2:30",150],["12:00",720],["01:45",105],["0:07",7]]) {
  assert.equal(parseDuration(display),minutes);
  assert.equal(parseDuration(formatDuration(minutes)),minutes);
}
for (const invalid of ["", "0", "0:04", "1:60", "1:3", "12:01", "13", "1.5", "-1:30", "abc", "1:30:00"])assert.ok(Number.isNaN(parseDuration(invalid)),invalid);
assert.equal(formatDuration(null),"");
assert.equal(durationLabel(90),"1:30 h");
assert.equal(durationLabel(150),"2:30 h");
console.log("Conversión de duraciones horas:minutos verificada.");
