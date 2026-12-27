# Building heights

Heights, kinds and storeys of buildings for the panorama (`js/buildingheights.js`), as points in
Web Mercator tiles of zoom 11. So far: Trentino (NUTS ITH2).

Source: **EUBUCCO v0.2** (https://eubucco.com), Milojevic-Dupont et al.,
under the Open Database License 1.0
(https://opendatacommons.org/licenses/odbl/1-0/). These files are derived from
it and are available under the same licence. 115 thousand heights are those of
the Provincia autonoma di Trento (its buildings of 2013), 65 thousand
EUBUCCO's estimates. Heights go to the top of the roof. Storeys, and the kinds
of some, are from **OpenStreetMap** (© OpenStreetMap contributors, ODbL; December
2026), the other kinds from the Province's survey.

Made by `tools/building-heights.py`, which describes the format and what is
left out. Against the shapes they come from, for 27 thousand OpenStreetMap
outlines in six towns, 97 % of those with a surveyed height get one, 0.07 m
off on average.
