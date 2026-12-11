package cz.remio.core

import cz.remio.core.net.AuthConfig
import cz.remio.core.net.Me
import cz.remio.core.net.RemioJson
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AuthConfigTest {
    private fun parse(json: String) = RemioJson.decodeFromString(AuthConfig.serializer(), json)

    @Test fun serverWithLocalAccountsAndOidc() {
        val c = parse("""{"oidc":{"name":"PocketID","issuer":"https://id.example","client_id":"remio","scopes":["openid","profile","email"]},
            "local":true,"registration":false,"mail":true,"setup":false,"issuer":"https://id.example","client_id":"remio","scopes":["openid"]}""")
        assertTrue(c.local)
        assertEquals("PocketID", c.provider?.name)
        assertEquals(listOf("openid", "profile", "email"), c.provider?.scopes)
    }

    @Test fun localAccountsOnly() {
        val c = parse("""{"oidc":null,"local":true,"registration":true,"mail":false,"setup":true}""")
        assertNull(c.provider)
        assertTrue(c.registration && c.setup)
    }

    @Test fun serverBeforeLocalAccountsIsOidcOnly() {
        val c = parse("""{"issuer":"https://id.example","client_id":"remio","scopes":["openid","profile"]}""")
        assertFalse(c.local)
        assertEquals("https://id.example", c.provider?.issuer)
    }

    @Test fun meFromAnOlderServerCountsAsOidc() {
        val m = RemioJson.decodeFromString(Me.serializer(), """{"id":"u1","display_name":"Jana"}""")
        assertTrue(m.oidc)
        assertFalse(m.hasPassword)
    }
}
