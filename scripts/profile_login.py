"""Sign in only to the simulator's demo build from a clean test browser."""
import os
from playwright.sync_api import expect


def sign_in(page, user=None):
    if page.locator('#login-user').is_visible():
        name = user or os.getenv('REFINERY_TEST_USER', 'test1')
        page.fill('#login-user', name)
        page.fill('#login-password', os.getenv('REFINERY_TEST_PASSWORD', name))
        page.click('#login-form button[type=submit]')
    page.locator('#account').wait_for(state='visible')
    page.locator('#installation-select option').first.wait_for(state='attached')


def saved(page):
    expect(page.locator('#save-status')).to_contain_text('Сохранено',timeout=30000)
