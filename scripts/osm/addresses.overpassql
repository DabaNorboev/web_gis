[out:json][timeout:120][maxsize:134217728];
area(3601157393)->.city;
(
  nwr["addr:housenumber"](area.city);
  nwr["addr:housename"](area.city);
  nwr["addr:full"](area.city);
  way["addr:interpolation"](area.city);
  rel["type"="associatedStreet"](area.city);
);
out meta geom;
