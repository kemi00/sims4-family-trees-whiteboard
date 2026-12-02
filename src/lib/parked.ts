/**
 * Features parked for now (user, Nov 28: they added clutter more than they
 * helped): photos and silhouettes on cards, nicknames. Custom markers came
 * back on Nov 30 as labels, with their own row in Highlight. And
 * (Nov 29) planning a noble title and titles of your own: the game lets a
 * player name its noble titles themselves, so the board shows the game's
 * titles from the save and nothing else. And (Dec 2) logging tries for a
 * planned baby: the player had to log each try by hand, and the user wants
 * nothing the board can't follow on its own. Hidden everywhere on the board,
 * their editor sections and controls with them; what a player entered stays
 * in the board file and the autosave, so switching one back on here brings
 * it all back.
 */
export const PARKED = { photos: true, nicknames: true, markers: false, titles: true, babyTries: true } as const;
