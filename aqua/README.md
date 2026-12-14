# Aqua

Sea charts for small boats (draft in progress).

Coastal gaps in the coarse depth grid receive an inferred below-1.2 m tint.
The fill is a bounded band along each shoreline, underneath marine depth
shading and land. Island and lagoon shores remain separate rings, and vector
tile clipping edges are excluded. It adds no numerical depths or contours;
existing marine model depths take precedence over the inferred fill.
