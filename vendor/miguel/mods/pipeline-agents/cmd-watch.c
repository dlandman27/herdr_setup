// Waits until cmd's held state differs from argv[1] (0/1), prints the new state, exits.
// "1" only after cmd stays down 200ms, so cmd-c and friends don't flash the badges.
// Gives up after 25s and prints the current state, inside exec()'s default timeout.
#include <ApplicationServices/ApplicationServices.h>
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>

static int down(void) {
  return (CGEventSourceFlagsState(kCGEventSourceStateCombinedSessionState) & kCGEventFlagMaskCommand) != 0;
}

int main(int argc, char **argv) {
  int was = argc > 1 && atoi(argv[1]);
  int heldFor = 0;
  for (int ms = 0; ms < 25000; ms += 20) {
    int now = down();
    heldFor = now ? heldFor + 20 : 0;
    if (was && !now) { puts("0"); return 0; }
    if (!was && heldFor >= 200) { puts("1"); return 0; }
    usleep(20000);
  }
  printf("%d\n", was);
  return 0;
}
