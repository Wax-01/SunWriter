// Palabras vacías de español e inglés, unidas (ADR 0021): artículos, preposiciones, conjunciones, pronombres, las
// formas de ser, estar, haber, «be», «have» y «do», los modales del inglés y los adverbios comunes. Los de «-mente» y «-ly» con significado
// propio («lentamente», «slowly») sí cuentan. En minúsculas y con sus tildes, como salen de `splitWords`.

const SPANISH = `
el la los las lo un una unos unas al del

a ante bajo cabe con contra de desde durante en entre hacia hasta mediante para por según sin so sobre tras versus vía

y e ni o u que pero mas sino aunque porque pues si como cuando donde mientras conque

yo tú él ella ello nosotros nosotras vosotros vosotras ellos ellas usted ustedes vos
me te se nos os le les mí ti sí conmigo contigo consigo
mi mis tu tus su sus nuestro nuestra nuestros nuestras vuestro vuestra vuestros vuestras
mío mía míos mías tuyo tuya tuyos tuyas suyo suya suyos suyas
este esta estos estas esto ese esa esos esas eso aquel aquella aquellos aquellas aquello
éste ésta éstos éstas ése ésa ésos ésas aquél aquélla aquéllos aquéllas
quien quienes cual cuales cuyo cuya cuyos cuyas cuanto cuanta cuantos cuantas
qué quién quiénes cuál cuáles cuánto cuánta cuántos cuántas dónde cómo cuándo adonde adónde
algo alguien algún alguno alguna algunos algunas nada nadie ningún ninguno ninguna ningunos ningunas
todo toda todos todas otro otra otros otras mismo misma mismos mismas
cada cualquier cualquiera cualesquiera varios varias ambos ambas

ser soy eres es somos sois son era eras éramos erais eran fui fuiste fue fuimos fuisteis fueron
seré serás será seremos seréis serán sería serías seríamos seríais serían
sea seas seamos seáis sean fuera fueras fuéramos fuerais fueran fuese fueses fuésemos fueseis fuesen
fuere fueres fuéremos fuereis fueren sé sed siendo sido

estar estoy estás está estamos estáis están estaba estabas estábamos estabais estaban
estuve estuviste estuvo estuvimos estuvisteis estuvieron
estaré estarás estará estaremos estaréis estarán estaría estarías estaríamos estaríais estarían
esté estés estemos estéis estén estuviera estuvieras estuviéramos estuvierais estuvieran
estuviese estuvieses estuviésemos estuvieseis estuviesen estuviere estuvieres estuviéremos estuviereis estuvieren
estad estando estado

haber he has ha hemos habéis han hay había habías habíamos habíais habían
hube hubiste hubo hubimos hubisteis hubieron
habré habrás habrá habremos habréis habrán habría habrías habríamos habríais habrían
haya hayas hayamos hayáis hayan hubiera hubieras hubiéramos hubierais hubieran
hubiese hubieses hubiésemos hubieseis hubiesen hubiere hubieres hubiéremos hubiereis hubieren
habed habiendo habido
`;

// Negación, afirmación y duda; cantidad; lugar; tiempo; modo.
const SPANISH_ADVERBS = `
no sí tampoco también quizá quizás acaso
muy más menos mucho poco tan tanto bastante demasiado casi apenas solo sólo solamente además incluso
aquí ahí allí acá allá cerca lejos dentro fuera arriba abajo delante detrás encima debajo adelante atrás donde
ya aún todavía ahora antes después luego entonces siempre nunca jamás hoy ayer pronto
así bien mal
`;

const ENGLISH = `
the a an

about above across after against along among around as at before behind below beneath beside between beyond by
down during except for from in inside into near of off on onto out outside over past since through throughout
till to toward towards under until up upon with within without

and or but nor so yet if because although though while whereas unless than whether when where

i me my mine myself you your yours yourself yourselves he him his himself she her hers herself it its itself
we us our ours ourselves they them their theirs themselves
this that these those who whom whose which what
all any anybody anyone anything both each either neither every everybody everyone everything
few many much none nobody nothing one other another some somebody someone something such same several

be am is are was were been being isn't aren't wasn't weren't
have has had having haven't hasn't hadn't
do does did done doing don't doesn't didn't

i'm i've i'd i'll you're you've you'd you'll he'd he'll she'd she'll it'd it'll
we're we've we'd we'll they're they've they'd they'll

can could may might must shall should will would cannot let's
can't couldn't mayn't mightn't mustn't shan't shouldn't won't wouldn't
could've might've must've should've would've
`;

const ENGLISH_ADVERBS = `
no not never yes also too maybe perhaps
very more most less least much little so quite rather enough almost nearly just only even else
here there where away back inside outside above below up down
now then already still yet again always ever soon today yesterday before after later once
well how thus together
`;

export const STOP_WORDS: ReadonlySet<string> = new Set(
  [SPANISH, SPANISH_ADVERBS, ENGLISH, ENGLISH_ADVERBS].join(" ").split(/\s+/).filter(Boolean),
);
