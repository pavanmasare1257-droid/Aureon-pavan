// lab/vulnerable.c — intentionally vulnerable toy binary (DISPOSABLE LAB VM ONLY)
// Compile: gcc -fno-stack-protector -z execstack -o vulnerable vulnerable.c
#include <stdio.h>

int main() {
    char buf[64];
    printf("input: ");
    gets(buf);   // unsafe: classic stack buffer overflow
    printf("echo: %s\n", buf);
    return 0;
}
