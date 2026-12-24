/**
 * Other Purafield Studio apps that suit a studio's teachers, linked from the
 * footer of the hosted marketing pages. Links carry UTMs so the arriving site
 * can count them; clicks here are counted by the site-wide outbound_click event.
 */
import { STUDIO_APP_LIVE } from "./studioApp";

const UTM = "utm_source=tandava_site&utm_medium=referral&utm_campaign=tandava_more_from_purafield";

export const SISTER_APPS = [
  {
    name: "CueCraft",
    blurb: "helps your teachers plan a class and practice the cues",
    href: `https://www.cuecraftyoga.com/?${UTM}`,
  },
  {
    name: "TeacherTree",
    blurb: "puts a teacher's weekly schedule on one page to share",
    href: `https://teachertree.app/?${UTM}`,
  },
] as const;

/**
 * Hosted site only. Same switch as the store badges: scripts/build-vercel.mjs
 * turns it on for tandavastudio.com and its previews, and self-hosted copies
 * stay off, so nobody else's studio software advertises our apps.
 */
export const SHOW_SISTER_APPS = STUDIO_APP_LIVE;
