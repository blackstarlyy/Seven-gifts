BEGIN;
UPDATE cases SET name = trim(regexp_replace(name, '[^[:alnum:] ]', '', 'g'));
DO $$
DECLARE
  defs CONSTANT text[][] := ARRAY[
    ['pebble','Pebble Box','0.36'],['ember','Ember Box','0.8'],['spark','Spark Box','1.2'],
    ['flint','Flint Box','1.8'],['copper','Copper Box','3.2'],['jade','Jade Box','5.5'],
    ['amber','Amber Box','7'],['topaz','Topaz Box','9'],['garnet','Garnet Box','11'],
    ['sapphire','Sapphire Box','13'],['magma','Magma Box','20'],['lava','Lava Box','25'],
    ['basalt','Basalt Box','30'],['onyx','Onyx Box','40'],['diamond','Diamond Box','50'],
    ['eclipse','Eclipse Box','65'],['inferno','Inferno Box','100'],['titan','Titan Box','130'],
    ['abyss','Abyss Box','175'],['royal','Royal Box','250'],['mythic','Mythic Box','350'],
    ['seven','Seven Box','500']
  ];
  d text[]; cid bigint; price numeric; target numeric;
  gids bigint[]; prices numeric[]; n int; i int;
  lo float8; hi float8; mid float8; ev float8; wsum float8; psum float8; w float8;
BEGIN
  FOREACH d SLICE 1 IN ARRAY defs LOOP
    price := d[3]::numeric;
    target := price * 0.85;
    INSERT INTO cases(slug,name,price_nano) VALUES (d[1], d[2], (price*1e9)::bigint)
      ON CONFLICT (slug) DO UPDATE SET name=EXCLUDED.name, price_nano=EXCLUDED.price_nano
      RETURNING id INTO cid;
    DELETE FROM case_items WHERE case_id=cid;
    SELECT array_agg(id), array_agg(floor_price_nano/1e9) INTO gids, prices FROM (
      (SELECT id, floor_price_nano FROM gifts
       WHERE is_active AND floor_price_nano BETWEEN price*0.04e9 AND price*10e9
       ORDER BY floor_price_nano DESC LIMIT 3)
      UNION
      (SELECT id, floor_price_nano FROM gifts
       WHERE is_active AND floor_price_nano BETWEEN price*0.04e9 AND price*10e9
       ORDER BY floor_price_nano ASC LIMIT 3)
      UNION
      (SELECT id, floor_price_nano FROM gifts
       WHERE is_active AND floor_price_nano BETWEEN price*0.04e9 AND price*10e9
       ORDER BY md5(slug || d[1]) LIMIT 6)
    ) t;
    n := array_length(gids,1);
    IF n IS NULL OR n < 3 THEN RAISE EXCEPTION 'hediye yetersiz: %', d[1]; END IF;
    lo := -8; hi := 6;
    FOR i IN 1..60 LOOP
      mid := (lo+hi)/2; wsum := 0; psum := 0;
      FOR j IN 1..n LOOP
        w := power(price::float8/prices[j]::float8, mid);
        wsum := wsum + w; psum := psum + w*prices[j]::float8;
      END LOOP;
      ev := psum/wsum;
      IF ev > target THEN lo := mid; ELSE hi := mid; END IF;
    END LOOP;
    FOR j IN 1..n LOOP
      INSERT INTO case_items(case_id,gift_id,weight)
      VALUES (cid, gids[j], GREATEST(1, round(power(price::float8/prices[j]::float8, mid)*10000000)::int));
    END LOOP;
    RAISE NOTICE '% hazir: % hediye', d[1], n;
  END LOOP;
END $$;
UPDATE cases c SET sort = s.rn FROM (
  SELECT id, row_number() OVER (ORDER BY price_nano) AS rn FROM cases
) s WHERE s.id = c.id;
COMMIT;
SELECT c.slug, c.name, c.price_nano/1e9 AS fiyat, count(ci.*) AS hediye,
  round((sum(ci.weight*g.floor_price_nano)::numeric/sum(ci.weight))/c.price_nano*100,1) AS rtp
FROM cases c JOIN case_items ci ON ci.case_id=c.id JOIN gifts g ON g.id=ci.gift_id
GROUP BY c.slug,c.name,c.price_nano,c.sort ORDER BY c.sort;
