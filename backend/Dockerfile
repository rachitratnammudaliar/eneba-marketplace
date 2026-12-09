# Production image for Render (free tier). PHP 8.3 + Apache, pdo_pgsql and sodium.
FROM php:8.3-apache

RUN apt-get update \
 && apt-get install -y --no-install-recommends libpq-dev \
 && docker-php-ext-install pdo_pgsql \
 && rm -rf /var/lib/apt/lists/* \
 && a2enmod rewrite headers \
 && sed -i 's/ServerTokens OS/ServerTokens Prod/; s/ServerSignature On/ServerSignature Off/' /etc/apache2/conf-available/security.conf \
 && echo 'expose_php = Off' > /usr/local/etc/php/conf.d/hardening.ini

# Serve only public/ — source code and the seed script are not web-accessible
ENV APACHE_DOCUMENT_ROOT=/var/www/html/public
RUN sed -ri 's!/var/www/html!${APACHE_DOCUMENT_ROOT}!g' /etc/apache2/sites-available/*.conf \
 && printf '<Directory /var/www/html/public>\n  AllowOverride None\n  RewriteEngine On\n  RewriteCond %%{REQUEST_FILENAME} !-f\n  RewriteRule ^ index.php [QSA,L]\n</Directory>\n' > /etc/apache2/conf-enabled/app.conf

COPY . /var/www/html/
RUN rm -f /var/www/html/.env && chown -R www-data:www-data /var/www/html

# Render sets $PORT; Apache must listen on it
CMD sed -i "s/Listen 80/Listen ${PORT:-80}/" /etc/apache2/ports.conf \
 && sed -i "s/:80>/:${PORT:-80}>/" /etc/apache2/sites-available/000-default.conf \
 && php /var/www/html/db/seed.php \
 && apache2-foreground
