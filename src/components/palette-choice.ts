// Si en este documento ya se eligió un estilo a mano, lo guardado que traiga una página (quizá conservada de
// antes del cambio) no debe deshacerlo. Una recarga completa lo olvida, y entonces manda la cuenta.
let chosen = false;

export const chosenHere = () => {
  chosen = true;
};

export const wasChosenHere = () => chosen;
