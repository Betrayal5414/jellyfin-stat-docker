describe('$localize', () => {
  it('évalue $localize sans traduction', () => {
    expect($localize`Bonjour`).toBe('Bonjour');
  });
});
