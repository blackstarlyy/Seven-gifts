insert into cases (slug,name,price_nano,sort) values
 ('gift-box','🎁 Gift Box',550000000,1),
 ('premium-box','💎 Premium Box',4500000000,3),
 ('whale-box','🐋 Whale Box',17500000000,5)
on conflict (slug) do update set name=excluded.name, price_nano=excluded.price_nano, sort=excluded.sort;
update cases set price_nano=2500000000,  sort=2 where slug='starter';
update cases set price_nano=15000000000, sort=4 where slug='volcano';
update cases set price_nano=80000000000, sort=6 where slug='obsidian';
