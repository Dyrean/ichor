// Blood functions that GTK calls. Blood can't pass their addresses itself; this only looks them up.
void bloodroam_on_event(void *, void *);
void bloodroam_on_message(void *, void *, void *);
int bloodroam_on_policy(void *, void *, int, void *);
int bloodroam_on_failed(void *, int, void *, void *, void *);
void bloodroam_on_click(void *, void *, void *);
int bloodroam_on_tick(void *);

void *bloodroam_callback(int n) {
    void *all[] = {(void *)bloodroam_on_event, (void *)bloodroam_on_message, (void *)bloodroam_on_policy,
                   (void *)bloodroam_on_failed, (void *)bloodroam_on_click, (void *)bloodroam_on_tick};
    return all[n];
}
