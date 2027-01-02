<script lang="ts">
  import { competitionBell, bellMark } from './competitionBell'
</script>

<svg viewBox="0 0 300 290" fill="none" aria-hidden="true" focusable="false">
  <defs>
    <pattern id="engraving" width=".75" height=".75" patternTransform="rotate(32)" patternUnits="userSpaceOnUse">
      <path d="M.2 0v.75" stroke="currentColor" stroke-width=".23" />
    </pattern>
  </defs>
  <g stroke="currentColor" stroke-width="1" opacity=".35">
    <circle cx="150" cy="145" r="118" stroke-dasharray="3 5"/>
    <path d="M24 146H276M150 12V270M40 249h220M69 40H231" opacity=".45"/>
    <path d="M25 140v11m246-11v11M145 27h10m-10 236h10M57 244v10m190-10v10"/>
  </g>
  <g transform="translate(40 34) scale(5.5)">
    <path d="M3 39h35l-10 1.8H10z" fill="url(#engraving)" opacity=".55"/>
    <path d={competitionBell} fill="currentColor" fill-rule="evenodd"/>
    <path d="M7.4 12Q7.1 4.7 12.6 3.2Q20 1.1 27.4 3.2Q32.9 4.7 32.6 12M10.8 12Q10 6.7 14.4 5.6Q20 4.5 25.6 5.6Q30 6.7 29.2 12" stroke="var(--bell-paper)" stroke-width=".36"/>
    <path d="M7 13h4Q12 16 19 15Q9 20 12.4 38Q5.4 33 6.3 25Z" fill="var(--bell-paper)"/>
    <path d="M7 13h4Q12 16 19 15Q9 20 12.4 38Q5.4 33 6.3 25Z" fill="url(#engraving)"/>
    <path d="M33 13h-4M33.4 25.7Q34 32.5 27 37.6" stroke="var(--bell-paper)" stroke-width=".4" stroke-linecap="round"/>
    <path d={bellMark} fill="var(--bell-paper)"/>
  </g>
</svg>

<style>
  svg { display: block; width: 100%; color: var(--color-accent); }
</style>
