// node seed.mjs > seed.sql — fake library for local testing only.
const M = [
 ['Home Alone',1990,'Comedy, Family','PG',103,6.9,'A boy accidentally left behind defends his house from burglars over Christmas.'],
 ['Elf',2003,'Comedy, Family, Fantasy','PG',97,7.1,'Raised by elves at the North Pole, Buddy travels to New York to find his father.'],
 ['Die Hard',1988,'Action, Thriller','R',132,8.2,'A New York cop takes on terrorists at a Christmas party in an LA tower.'],
 ['The Holiday',2006,'Comedy, Romance','PG-13',136,6.9,'Two women swap homes over the Christmas holiday and find romance.'],
 ['Knives Out',2019,'Comedy, Crime, Mystery','PG-13',130,7.9,'A detective investigates the death of a crime novelist at his family estate.'],
 ['Glass Onion',2022,'Comedy, Crime, Mystery','PG-13',139,7.1,'Benoit Blanc travels to a private Greek island for a tech billionaire murder game.'],
 ['Oppenheimer',2023,'Drama, History','R',180,8.3,'The story of the scientist behind the atomic bomb.'],
 ['Barbie',2023,'Comedy, Fantasy','PG-13',114,6.8,'Barbie leaves Barbieland for the real world.'],
 ['Dune: Part Two',2024,'Science Fiction, Adventure','PG-13',166,8.5,'Paul Atreides unites with the Fremen on the desert planet Arrakis.'],
 ['Inside Out 2',2024,'Animation, Family, Comedy','PG',96,7.6,'Riley enters her teens and new emotions arrive.'],
 ['The Wild Robot',2024,'Animation, Family, Science Fiction','PG',102,8.2,'A robot shipwrecked on an island learns to survive and raises a gosling.'],
 ['Wicked',2024,'Fantasy, Music, Romance','PG',160,7.5,'The untold story of the witches of Oz.'],
 ['Top Gun: Maverick',2022,'Action, Drama','PG-13',131,8.2,'Maverick trains a new generation of pilots for a dangerous mission.'],
 ['Everything Everywhere All at Once',2022,'Science Fiction, Comedy, Action','R',139,7.8,'A laundromat owner jumps across the multiverse.'],
 ['Get Out',2017,'Horror, Thriller, Mystery','R',104,7.8,'A young man uncovers a disturbing secret at his girlfriend\'s family home.'],
 ['A Quiet Place',2018,'Horror, Science Fiction','PG-13',90,7.5,'A family must live in silence to avoid monsters that hunt by sound.'],
 ['The Godfather',1972,'Crime, Drama','R',175,9.2,'The aging patriarch of a New York mafia dynasty transfers control to his son.'],
 ['Goodfellas',1990,'Crime, Drama','R',146,8.7,'The rise and fall of a mob associate in New York.'],
 ['Pulp Fiction',1994,'Crime, Thriller','R',154,8.9,'Interwoven stories of LA criminals.'],
 ['The Princess Bride',1987,'Adventure, Family, Fantasy, Comedy, Romance','PG',98,8.0,'A grandfather reads a tale of true love and high adventure.'],
 ['Back to the Future',1985,'Adventure, Comedy, Science Fiction','PG',116,8.5,'A teen travels back to 1955 in a DeLorean time machine.'],
 ['Jurassic Park',1993,'Adventure, Science Fiction, Action','PG-13',127,8.2,'Dinosaurs are brought back to life on a remote island theme park.'],
 ['When Harry Met Sally...',1989,'Comedy, Romance','R',96,7.7,'Can men and women ever just be friends? Over years in New York, Harry and Sally find out.'],
 ['Ghostbusters',1984,'Comedy, Fantasy','PG',105,7.8,'Three parapsychologists start a ghost-catching business in New York.'],
 ['The Shining',1980,'Horror, Drama','R',146,8.4,'A family heads to an isolated hotel for the winter where an evil presence lurks.'],
 ['Casablanca',1942,'Drama, Romance, War','PG',102,8.5,'A cafe owner in wartime Morocco must choose between love and virtue.'],
 ['It\'s a Wonderful Life',1946,'Drama, Family, Fantasy','PG',130,8.6,'An angel shows a despairing man what life would be like had he never been born, on Christmas Eve.'],
 ['National Lampoon\'s Christmas Vacation',1989,'Comedy','PG-13',97,7.5,'The Griswolds\' family Christmas spirals into chaos.'],
 ['The Grinch',2018,'Animation, Family, Comedy','PG',86,6.4,'A grumpy Grinch plots to steal Christmas from Whoville.'],
 ['Klaus',2019,'Animation, Family, Comedy','PG',96,8.2,'A selfish postman befriends a reclusive toymaker in a frozen northern town.'],
 ['Frozen',2013,'Animation, Family, Fantasy','PG',102,7.4,'A princess sets off to find her sister whose icy powers trapped the kingdom in eternal winter.'],
 ['Moana',2016,'Animation, Family, Adventure','PG',107,7.6,'A spirited teen sails across the ocean on a daring mission.'],
 ['Encanto',2021,'Animation, Family, Fantasy, Music','PG',102,7.2,'A Colombian family with magical gifts.'],
 ['Paddington 2',2017,'Family, Comedy, Adventure','PG',103,7.8,'Paddington is framed for stealing a pop-up book in London.'],
 ['Spider-Man: Into the Spider-Verse',2018,'Animation, Action, Adventure','PG',117,8.4,'Teen Miles Morales becomes the Spider-Man of his universe.'],
 ['The Lego Movie',2014,'Animation, Comedy, Family','PG',100,7.7,'An ordinary Lego figure is mistaken for the chosen one.'],
 ['Free Solo',2018,'Documentary','PG-13',100,8.1,'Alex Honnold attempts to climb El Capitan without ropes.'],
 ['My Octopus Teacher',2020,'Documentary','TV-G',85,8.1,'A filmmaker forges a bond with an octopus in a South African kelp forest.'],
 ['John Mulaney: Kid Gorgeous',2018,'Comedy, Stand-Up','TV-MA',65,8.0,'The comedian riffs on childhood and Ice Cube.'],
 ['Bo Burnham: Inside',2021,'Comedy, Music, Stand-Up','TV-MA',87,8.7,'Made alone during the pandemic.'],
 ['Hereditary',2018,'Horror, Mystery, Drama','R',127,7.3,'A grieving family is haunted by tragic and disturbing occurrences.'],
 ['Hocus Pocus',1993,'Comedy, Family, Fantasy','PG',96,6.9,'Three witches are resurrected on Halloween night in Salem.'],
 ['The Notebook',2004,'Drama, Romance','PG-13',123,7.8,'A poor man and a rich woman fall in love in the 1940s.'],
 ['Crazy Rich Asians',2018,'Comedy, Romance','PG-13',120,6.9,'A New Yorker travels to Singapore to meet her boyfriend\'s family.'],
 ['Ocean\'s Eleven',2001,'Crime, Thriller, Comedy','PG-13',116,7.8,'Danny Ocean gathers a crew to rob three Las Vegas casinos.'],
 ['Mad Max: Fury Road',2015,'Action, Adventure, Science Fiction','R',120,8.1,'In a post-apocalyptic desert, Max teams up with Furiosa.'],
 ['Jaws',1975,'Thriller, Adventure, Horror','PG',124,8.1,'A shark terrorizes a summer beach town.'],
 ['Groundhog Day',1993,'Comedy, Fantasy, Romance','PG',101,8.0,'A weatherman relives the same winter day again and again.'],
 ['The Matrix',1999,'Action, Science Fiction','R',136,8.7,'A hacker learns the truth about reality.'],
 ['Interstellar',2014,'Science Fiction, Drama, Adventure','PG-13',169,8.7,'Explorers travel through a wormhole to save humanity.'],
 ['Spirited Away',2001,'Animation, Family, Fantasy','PG',125,8.6,'A girl enters a world of spirits.'],
 ['Airplane!',1980,'Comedy','PG',88,7.7,'A former pilot must land a plane after the crew gets food poisoning.'],
 ['The Big Lebowski',1998,'Comedy, Crime','R',117,8.1,'The Dude is mistaken for a millionaire.'],
 ['Love Actually',2003,'Comedy, Romance, Drama','R',135,7.6,'Interwoven love stories in London in the weeks before Christmas.'],
 ['Wonka',2023,'Family, Fantasy, Comedy, Music','PG',116,7.0,'Young Willy Wonka arrives in a town to open a chocolate shop.'],
 ['Anyone But You',2023,'Comedy, Romance','R',103,6.1,'Two enemies pretend to be a couple at a wedding in Australia.'],
 ['Civil War',2024,'Action, War, Drama','R',109,7.0,'Journalists travel across a fractured America.'],
 ['Deadpool & Wolverine',2024,'Action, Comedy, Science Fiction','R',128,7.6,'Deadpool recruits a reluctant Wolverine.'],
];
const S = [
 ['The Office',2005,'Comedy','TV-14',22,9,8.9,'A mockumentary on a group of office workers in Scranton.'],
 ['Parks and Recreation',2009,'Comedy','TV-PG',22,7,8.6,'Leslie Knope works in the Pawnee parks department.'],
 ['Bluey',2018,'Animation, Family, Comedy','TV-Y',7,3,9.3,'A Blue Heeler puppy and her family turn everyday life into adventures.'],
 ['Ted Lasso',2020,'Comedy, Drama','TV-MA',45,3,8.8,'An American football coach takes over an English soccer team.'],
 ['Severance',2022,'Drama, Mystery, Science Fiction, Thriller','TV-MA',52,2,8.7,'Office workers surgically divide their work and personal memories.'],
 ['The Bear',2022,'Comedy, Drama','TV-MA',32,3,8.5,'A chef returns to Chicago to run his family sandwich shop.'],
 ['Only Murders in the Building',2021,'Comedy, Crime, Mystery','TV-MA',33,4,8.1,'Three neighbors start a true-crime podcast in New York.'],
 ['Planet Earth II',2016,'Documentary','TV-G',50,1,9.5,'Wildlife across the planet.'],
 ['Breaking Bad',2008,'Crime, Drama, Thriller','TV-MA',47,5,9.5,'A chemistry teacher turns to making meth.'],
 ['Seinfeld',1989,'Comedy','TV-PG',22,9,8.9,'Four friends in New York and the minutiae of daily life.'],
 ['Friends',1994,'Comedy, Romance','TV-14',22,10,8.9,'Six friends navigating life and love in Manhattan.'],
 ['Stranger Things',2016,'Drama, Fantasy, Horror','TV-14',55,4,8.7,'Kids in a small town uncover supernatural mysteries.'],
 ['Abbott Elementary',2021,'Comedy','TV-PG',22,4,8.2,'Teachers at a Philadelphia public school.'],
 ['Avatar: The Last Airbender',2005,'Animation, Adventure, Family','TV-Y7',23,3,9.3,'Aang must master the four elements to save the world.'],
 ['Great British Bake Off',2010,'Reality','TV-G',58,6,8.6,'Amateur bakers compete in a tent in the English countryside.'],
 ['Shogun',2024,'Drama, History, War','TV-MA',58,1,8.7,'A shipwrecked English sailor in feudal Japan.'],
 ['Curb Your Enthusiasm',2000,'Comedy','TV-MA',28,12,8.8,'Larry David in Los Angeles.'],
 ['Is It Cake?',2022,'Reality, Game Show','TV-G',35,3,6.3,'Bakers fool judges with hyperrealistic cakes.'],
];
const q = (v) => v == null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`;
const now = new Date().toISOString();
const out = [];
out.push(`INSERT OR REPLACE INTO plex_libraries VALUES ('1','Movies','movie',0,${q(now)}),('2','TV Shows','show',0,${q(now)}),('3','Music','artist',0,${q(now)}),('4','Home Videos','movie',0,${q(now)});`);
out.push(`INSERT OR REPLACE INTO tonight_settings (id, machine_id) VALUES (1,'devmachineid');`);
let id = 1000;
const ago = (d) => new Date(Date.now() - d * 86400000).toISOString();
M.forEach((m, i) => {
  const [t, y, g, cr, min, r, s] = m;
  out.push(`INSERT OR REPLACE INTO plex_items (id,library_id,type,title,year,genres,content_rating,duration_ms,audience_rating,summary,added_at,synced_at,thumb_key,file_path) VALUES (${q(String(++id))},'1','movie',${q(t)},${y},${q(g)},${q(cr)},${min * 60000},${r},${q(s)},${q(ago(i * 7 % 400))},${q(now)},'/library/metadata/x/thumb','/volume1/movies/${t.replace(/'/g, '')}.mkv');`);
});
out.push(`INSERT OR REPLACE INTO plex_items (id,library_id,type,title,year,genres,duration_ms,summary,added_at,synced_at) VALUES ('9999','4','movie','Beach trip 2019',2019,'',3600000,'private',${q(now)},${q(now)});`);
S.forEach((sh, i) => {
  const [t, y, g, cr, epMin, seasons, r, s] = sh;
  const sid = String(++id);
  out.push(`INSERT OR REPLACE INTO plex_items (id,library_id,type,title,year,genres,content_rating,audience_rating,summary,added_at,synced_at,thumb_key) VALUES (${q(sid)},'2','show',${q(t)},${y},${q(g)},${q(cr)},${r},${q(s)},${q(ago(i * 11 % 300))},${q(now)},'/x');`);
  for (let sn = 1; sn <= Math.min(seasons, 3); sn++) {
    const se = String(++id);
    out.push(`INSERT OR REPLACE INTO plex_items (id,library_id,parent_id,type,title,season_number,synced_at) VALUES (${q(se)},'2',${q(sid)},'season','Season ${sn}',${sn},${q(now)});`);
    for (let e = 1; e <= 10; e++) {
      out.push(`INSERT OR REPLACE INTO plex_items (id,library_id,parent_id,type,title,season_number,episode_number,duration_ms,summary,synced_at,thumb_key,added_at) VALUES (${q(String(++id))},'2',${q(se)},'episode',${q(`Episode ${e}`)},${sn},${e},${(epMin + (e % 3)) * 60000},'Something happens.',${q(now)},'/x',${q(ago(i * 11 % 300))});`);
    }
  }
});
console.log(out.join('\n'));
