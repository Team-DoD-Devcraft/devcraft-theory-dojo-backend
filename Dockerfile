# Use official Node.js runtime as parent image
FROM node:20-alpine

# Set working directory inside container
WORKDIR /app

# Copy dependency definitions
COPY package*.json ./

# Install production dependencies
RUN npm ci --only=production

# Copy application source code
COPY . .

# Expose API port
EXPOSE 5001

# Set default environment
ENV PORT=5001
ENV NODE_ENV=production

# Start the server
CMD ["node", "src/index.js"]
