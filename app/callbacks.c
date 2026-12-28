// Blood functions that GTK calls. Blood can't pass their addresses itself; this only looks them up.
void ichor_on_event(void *, void *);
void ichor_on_message(void *, void *, void *);
int ichor_on_policy(void *, void *, int, void *);
int ichor_on_failed(void *, int, void *, void *, void *);
void ichor_on_click(void *, void *, void *);
int ichor_on_tick(void *);

void *ichor_callback(int n) {
    void *all[] = {(void *)ichor_on_event, (void *)ichor_on_message, (void *)ichor_on_policy,
                   (void *)ichor_on_failed, (void *)ichor_on_click, (void *)ichor_on_tick};
    return all[n];
}
