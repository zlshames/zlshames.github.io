import { PUBLIC_CONTACT_EMAIL } from "astro:env/client";

export const site = {
  name: "Zach Shames",
  title: "Zach Shames, Sr. Solutions Architect in threat intelligence",
  description:
    "Senior Solutions Architect in threat intelligence engineering at Securonix, and creator of BlueBubbles, the open-source app that brings iMessage to Android, Windows and Linux.",
  /** Shown in the contact section only when PUBLIC_CONTACT_EMAIL is set. */
  email: PUBLIC_CONTACT_EMAIL,
  links: {
    linkedin: "https://www.linkedin.com/in/zach-shames-86549984",
    github: "https://github.com/zlshames",
    bluebubbles: "https://bluebubbles.app",
    bluebubblesRepo: "https://github.com/BlueBubblesApp/bluebubbles-app",
  },
};
