INSERT INTO gifts (slug,name,collection,floor_price_nano,rarity) VALUES
 ('bday-candle','B-Day Candle','Gifts',1500000000,'common'),
 ('eternal-candle','Eternal Candle','Gifts',2000000000,'common'),
 ('snake-box','Snake Box','Gifts',3000000000,'rare'),
 ('homemade-cake','Homemade Cake','Gifts',4000000000,'rare'),
 ('precious-peach','Precious Peach','Gifts',25000000000,'epic'),
 ('durovs-cap','Durov''s Cap','Gifts',80000000000,'legendary'),
 ('plush-pepe','Plush Pepe','Gifts',500000000000,'mythic')
ON CONFLICT (slug) DO UPDATE SET floor_price_nano=EXCLUDED.floor_price_nano, rarity=EXCLUDED.rarity;

INSERT INTO cases (slug,name,price_nano,sort) VALUES
 ('starter','Starter Box',1000000000,1),
 ('volcano','Volcano Box',5000000000,2),
 ('obsidian','Obsidian Box',25000000000,3)
ON CONFLICT (slug) DO UPDATE SET price_nano=EXCLUDED.price_nano;

INSERT INTO case_items (case_id,gift_id,weight)
SELECT c.id,g.id,v.weight FROM (VALUES
 ('starter','bday-candle',5000),('starter','eternal-candle',3000),
 ('starter','snake-box',1500),('starter','homemade-cake',450),
 ('starter','precious-peach',50),
 ('volcano','snake-box',4000),('volcano','homemade-cake',3500),
 ('volcano','precious-peach',2000),('volcano','durovs-cap',480),
 ('volcano','plush-pepe',20),
 ('obsidian','precious-peach',6000),('obsidian','durovs-cap',3500),
 ('obsidian','plush-pepe',500)
) AS v(case_slug,gift_slug,weight)
JOIN cases c ON c.slug=v.case_slug
JOIN gifts g ON g.slug=v.gift_slug
ON CONFLICT (case_id,gift_id) DO UPDATE SET weight=EXCLUDED.weight;
